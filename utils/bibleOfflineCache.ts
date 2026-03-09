/**
 * Bible Offline Cache — IndexedDB-backed storage for Bible translations.
 *
 * Two data stores:
 *   1. "bibles"  — Full public-domain Bibles (keyed by version code)
 *   2. "verses"  — Individual verse cache for any version (keyed by ref string)
 *
 * Background downloads:
 *   - BBE, ASV   → GitHub JSON (fast, single request per version)
 *   - WEB, YLT, DARBY → bible-api.com chapter by chapter (slower, ~7 min each)
 *
 * All copyrighted verse lookups are cached in "verses" as they happen,
 * building an ever-growing offline library from normal usage.
 */

const DB_NAME = 'creenly-bible-offline';
const DB_VERSION = 1;

import { OFFLINE_VERSIONS, findBookKey } from './bible';

// ── Types ──────────────────────────────────────────────────────────────────

type BibleBook = {
    abbrev: string;
    name?: string;
    chapters: string[][]; // chapters[chapterIndex][verseIndex] = verse text
};

type FullBible = BibleBook[];

// ── IndexedDB helpers ──────────────────────────────────────────────────────

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(new Error('IndexedDB not available'));
            return;
        }
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('bibles')) {
                db.createObjectStore('bibles'); // key = version code e.g. "WEB"
            }
            if (!db.objectStoreNames.contains('verses')) {
                db.createObjectStore('verses'); // key = "VERSION:book:ch:v"
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
    return dbPromise;
}

async function idbGet<T>(store: string, key: string): Promise<T | undefined> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const req = tx.objectStore(store).get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () => reject(req.error);
    });
}

async function idbPut(store: string, key: string, value: any): Promise<void> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

async function idbGetAllKeys(store: string): Promise<string[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const req = tx.objectStore(store).getAllKeys();
        req.onsuccess = () => resolve(req.result as string[]);
        req.onerror = () => reject(req.error);
    });
}

// ── Public API ─────────────────────────────────────────────────────────────

/**
 * Look up a verse from an offline-downloaded full Bible.
 * Returns the verse text or undefined if not available offline.
 */
export async function getOfflineVerse(
    version: string,
    bookAbbrev: string,
    chapter: number,
    verse: number
): Promise<string | undefined> {
    try {
        // 1. Check full Bible download
        const bible = await idbGet<FullBible>('bibles', version);
        if (bible) {
            const book = bible.find(b => b.abbrev === bookAbbrev);
            if (book && book.chapters[chapter - 1] && book.chapters[chapter - 1][verse - 1]) {
                return book.chapters[chapter - 1][verse - 1];
            }
        }

        // 2. Check individual verse cache
        const key = `${version}:${bookAbbrev}:${chapter}:${verse}`;
        const cached = await idbGet<string>('verses', key);
        return cached;
    } catch {
        return undefined;
    }
}

/**
 * Cache a single verse (called after any successful API lookup).
 */
export async function cacheVerse(
    version: string,
    bookAbbrev: string,
    chapter: number,
    verse: number,
    text: string
): Promise<void> {
    try {
        const key = `${version}:${bookAbbrev}:${chapter}:${verse}`;
        await idbPut('verses', key, text);
    } catch {
        // Silent fail — caching is best-effort
    }
}

/**
 * Migrate existing localStorage cache to IndexedDB (run once).
 */
export async function migrateLocalStorageCache(): Promise<void> {
    if (typeof localStorage === 'undefined') return;
    try {
        const raw = localStorage.getItem('bible_cache_v1');
        if (!raw) return;

        const cache = JSON.parse(raw) as Record<string, Record<string, Record<number, Record<number, string>>>>;
        let count = 0;

        for (const version of Object.keys(cache)) {
            for (const book of Object.keys(cache[version])) {
                for (const ch of Object.keys(cache[version][book])) {
                    for (const v of Object.keys((cache[version][book] as any)[ch])) {
                        const text = (cache[version][book] as any)[ch][v];
                        if (text) {
                            // We need the abbrev. The book key in the old cache is the canonical name.
                            // Look up the abbrev from the canonical name.
                            const abbrev = findBookKey(book) || book.toLowerCase();
                            await cacheVerse(version, abbrev, Number(ch), Number(v), text);
                            count++;
                        }
                    }
                }
            }
        }

        if (count > 0) {
            console.log(`[BibleCache] Migrated ${count} verses from localStorage to IndexedDB`);
            // Don't delete localStorage yet — keep as fallback for a while
            localStorage.setItem('bible_cache_migrated', 'true');
        }
    } catch (e) {
        console.error('[BibleCache] Migration error:', e);
    }
}

/**
 * Get download status for all downloadable versions.
 */
export async function getDownloadStatus(): Promise<Record<string, boolean>> {
    try {
        const keys = await idbGetAllKeys('bibles');
        const status: Record<string, boolean> = {};
        for (const version of OFFLINE_VERSIONS) {
            status[version] = keys.includes(version);
        }
        return status;
    } catch {
        // Assume KJV is always available locally
        return { KJV: true };
    }
}

// ── Download / conversion logic ────────────────────────────────────────────

/**
 * Downloads all successfully scraped offline versions from the local public folder.
 * Skips versions already in IndexedDB. Safe to call multiple times.
 */
export async function downloadOfflineVersions(
    onProgress?: (msg: string) => void,
    signal?: AbortSignal
): Promise<void> {
    const status = await getDownloadStatus();

    for (const version of OFFLINE_VERSIONS) {
        if (signal?.aborted) break;

        // Skip if KJV (already bundled) or already downloaded
        if (version === 'KJV' || status[version]) {
            onProgress?.(`${version} already available ✓`);
            continue;
        }

        try {
            onProgress?.(`Downloading ${version}...`);
            const url = `/bibles/${version.toLowerCase()}.json`;
            const resp = await fetch(url, { signal });

            if (!resp.ok) {
                // Ignore 404s if a source hasn't been scraped yet
                onProgress?.(`${version} not found locally (will fetch online when needed)`);
                continue;
            }

            const bible: FullBible = await resp.json();

            if (!bible || bible.length < 60) {
                throw new Error(`Incomplete parsing logic for ${version}`);
            }

            await idbPut('bibles', version, bible);
            onProgress?.(`${version} complete ✓`);
        } catch (e: any) {
            if (e.name !== 'AbortError') {
                console.error(`[BibleCache] Failed to download ${version}:`, e);
                onProgress?.(`${version} failed: ${e.message}`);
            }
        }
    }

    onProgress?.('All downloads complete');
}

/**
 * Get list of versions available for offline download.
 */
export function getDownloadableVersions(): string[] {
    return [...OFFLINE_VERSIONS];
}
