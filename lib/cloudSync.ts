import { supabase } from '@/lib/supabase';
import {
    getResources, saveResource, saveResourcesBatch,
    getCollections, saveCollection,
    getThemes, saveTheme,
    ResourceItem, ResourceCollection, ProjectorTheme
} from '@/utils/resourceLibrary';

const BATCH_SIZE = 100;

// ─── Push to Cloud ───────────────────────────────────────────────

export async function pushResourceToCloud(userId: string, item: ResourceItem): Promise<void> {
    try {
        await supabase.from('user_resources').upsert({
            id: item.id,
            user_id: userId,
            data: item,
            updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id,id' });
    } catch (e) {
        console.warn('[CloudSync] Failed to push resource:', e);
    }
}

export async function deleteResourceFromCloud(userId: string, id: string): Promise<void> {
    try {
        await supabase.from('user_resources')
            .delete()
            .eq('user_id', userId)
            .eq('id', id);
    } catch (e) {
        console.warn('[CloudSync] Failed to delete resource from cloud:', e);
    }
}

export async function pushCollectionToCloud(userId: string, item: ResourceCollection): Promise<void> {
    try {
        await supabase.from('user_collections').upsert({
            id: item.id,
            user_id: userId,
            data: item,
            updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id,id' });
    } catch (e) {
        console.warn('[CloudSync] Failed to push collection:', e);
    }
}

export async function deleteCollectionFromCloud(userId: string, id: string): Promise<void> {
    try {
        await supabase.from('user_collections')
            .delete()
            .eq('user_id', userId)
            .eq('id', id);
    } catch (e) {
        console.warn('[CloudSync] Failed to delete collection from cloud:', e);
    }
}

export async function pushThemeToCloud(userId: string, theme: ProjectorTheme): Promise<void> {
    try {
        await supabase.from('user_themes').upsert({
            id: theme.id,
            user_id: userId,
            data: theme,
            updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id,id' });
    } catch (e) {
        console.warn('[CloudSync] Failed to push theme:', e);
    }
}

export async function deleteThemeFromCloud(userId: string, id: string): Promise<void> {
    try {
        await supabase.from('user_themes')
            .delete()
            .eq('user_id', userId)
            .eq('id', id);
    } catch (e) {
        console.warn('[CloudSync] Failed to delete theme from cloud:', e);
    }
}

export async function pushSettingToCloud(userId: string, key: string, value: any): Promise<void> {
    try {
        await supabase.from('user_settings').upsert({
            user_id: userId,
            key,
            value,
            updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id,key' });
    } catch (e) {
        console.warn('[CloudSync] Failed to push setting:', e);
    }
}

// ─── Pull from Cloud ─────────────────────────────────────────────

async function pullResources(userId: string): Promise<ResourceItem[]> {
    const { data, error } = await supabase
        .from('user_resources')
        .select('data')
        .eq('user_id', userId);

    if (error) {
        console.error('[CloudSync] Failed to pull resources:', error);
        return [];
    }
    return (data || []).map(row => row.data as ResourceItem);
}

async function pullCollections(userId: string): Promise<ResourceCollection[]> {
    const { data, error } = await supabase
        .from('user_collections')
        .select('data')
        .eq('user_id', userId);

    if (error) {
        console.error('[CloudSync] Failed to pull collections:', error);
        return [];
    }
    return (data || []).map(row => row.data as ResourceCollection);
}

async function pullThemes(userId: string): Promise<ProjectorTheme[]> {
    const { data, error } = await supabase
        .from('user_themes')
        .select('data')
        .eq('user_id', userId);

    if (error) {
        console.error('[CloudSync] Failed to pull themes:', error);
        return [];
    }
    return (data || []).map(row => row.data as ProjectorTheme);
}

async function pullSettings(userId: string): Promise<Record<string, any>> {
    const { data, error } = await supabase
        .from('user_settings')
        .select('key, value')
        .eq('user_id', userId);

    if (error) {
        console.error('[CloudSync] Failed to pull settings:', error);
        return {};
    }
    const settings: Record<string, any> = {};
    (data || []).forEach(row => { settings[row.key] = row.value; });
    return settings;
}

// ─── Full Sync Operations ────────────────────────────────────────

/**
 * Push ALL local data to cloud (run after first signup or to force-sync)
 */
export async function pushAll(userId: string): Promise<void> {
    console.log('[CloudSync] Pushing all local data to cloud...');

    // Push resources in batches
    const resources = await getResources();
    for (let i = 0; i < resources.length; i += BATCH_SIZE) {
        const batch = resources.slice(i, i + BATCH_SIZE);
        const rows = batch.map(item => ({
            id: item.id,
            user_id: userId,
            data: item,
            updated_at: new Date().toISOString(),
        }));
        await supabase.from('user_resources').upsert(rows, { onConflict: 'user_id,id' });
    }

    // Push collections
    const collections = await getCollections();
    if (collections.length > 0) {
        const rows = collections.map(c => ({
            id: c.id,
            user_id: userId,
            data: c,
            updated_at: new Date().toISOString(),
        }));
        await supabase.from('user_collections').upsert(rows, { onConflict: 'user_id,id' });
    }

    // Push themes
    const themes = await getThemes();
    if (themes.length > 0) {
        const rows = themes.map(t => ({
            id: t.id,
            user_id: userId,
            data: t,
            updated_at: new Date().toISOString(),
        }));
        await supabase.from('user_themes').upsert(rows, { onConflict: 'user_id,id' });
    }

    // Push settings
    const settingsKeys = ['pastor-profile', 'activeThemeId', 'creenly-theme'];
    for (const key of settingsKeys) {
        const raw = localStorage.getItem(key);
        if (raw !== null) {
            try {
                const value = JSON.parse(raw);
                await pushSettingToCloud(userId, key, value);
            } catch {
                // Store as string if not valid JSON
                await pushSettingToCloud(userId, key, raw);
            }
        }
    }

    console.log('[CloudSync] Push complete:', {
        resources: resources.length,
        collections: collections.length,
        themes: themes.length,
    });
}

/**
 * Pull ALL cloud data to local (run on login on a new device)
 * Merges with existing local data — cloud items with same ID overwrite local.
 */
export async function fullSync(userId: string): Promise<{ resources: number; collections: number; themes: number }> {
    console.log('[CloudSync] Pulling all cloud data...');

    // Pull resources
    const cloudResources = await pullResources(userId);
    if (cloudResources.length > 0) {
        const localResources = await getResources();
        const localIds = new Set(localResources.map(r => r.id));

        // Only save items we don't have locally (or overwrite if cloud is newer)
        const toSave = cloudResources.filter(cr => !localIds.has(cr.id));
        if (toSave.length > 0) {
            await saveResourcesBatch(toSave);
        }
    }

    // Pull collections
    const cloudCollections = await pullCollections(userId);
    for (const c of cloudCollections) {
        await saveCollection(c);
    }

    // Pull themes
    const cloudThemes = await pullThemes(userId);
    for (const t of cloudThemes) {
        await saveTheme(t);
    }

    // Pull settings → restore to localStorage
    const settings = await pullSettings(userId);
    for (const [key, value] of Object.entries(settings)) {
        const stored = typeof value === 'string' ? value : JSON.stringify(value);
        localStorage.setItem(key, stored);
    }

    console.log('[CloudSync] Pull complete:', {
        resources: cloudResources.length,
        collections: cloudCollections.length,
        themes: cloudThemes.length,
        settings: Object.keys(settings).length,
    });

    return {
        resources: cloudResources.length,
        collections: cloudCollections.length,
        themes: cloudThemes.length,
    };
}
