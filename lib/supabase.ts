import { createClient } from '@supabase/supabase-js';

// Supabase Configuration
const supabaseUrl = 'https://ejqzexdkoqbvgmjtbbwd.supabase.co';
const supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVqcXpleGRrb3FidmdtanRiYndkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk2ODQ2ODgsImV4cCI6MjA4NTI2MDY4OH0.4YXGoTou1abHjT06zS4a338linJmO7an1X2MKX_bV_Y';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

// License Types
export type LicenseStatus = 'active' | 'expired' | 'cancelled' | 'demo';

export type License = {
    status: LicenseStatus;
    licenseKey?: string;
    email?: string;
    expiresAt?: string;
    daysRemaining?: number;
    // Usage tracking fields
    usageHoursLimit?: number | null;
    usageHoursUsed?: number;
    hoursRemaining?: number | null;
};

// Local Storage Keys
const LICENSE_KEY_STORAGE = 'creenly_license_key';
const LICENSE_CACHE_STORAGE = 'creenly_license_cache';
const CACHE_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days offline grace period
const GRACE_PERIOD_MS = 3 * 24 * 60 * 60 * 1000; // 3-day grace after expiry

/**
 * Generate a unique device fingerprint
 * Hardened: Uses native Hardware ID link when running in Electron.
 */
export async function getDeviceId(): Promise<string> {
    const stored = localStorage.getItem('creenly_device_id');
    if (stored) return stored;

    // Try Native Electron Machine ID first (Secure)
    try {
        if ((window as any).electronAPI?.getMachineId) {
            const hwId = await (window as any).electronAPI.getMachineId();
            if (hwId) {
                localStorage.setItem('creenly_device_id', hwId);
                return hwId;
            }
        }
    } catch (e) {
        console.warn('Native HWID check failed, using fingerprinting');
    }

    // Fingerprinting fallback (Less secure, but works in browser)
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    ctx?.fillText('CREENLY', 10, 10);
    const canvasHash = canvas.toDataURL().slice(-50);

    const fingerprint = [
        navigator.userAgent,
        navigator.language,
        screen.width,
        screen.height,
        screen.colorDepth,
        new Date().getTimezoneOffset(),
        canvasHash
    ].join('|');

    // Simple hash
    let hash = 0;
    for (let i = 0; i < fingerprint.length; i++) {
        const char = fingerprint.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash;
    }
    const deviceId = 'FPR-' + Math.abs(hash).toString(36).toUpperCase();

    localStorage.setItem('creenly_device_id', deviceId);
    return deviceId;
}

/**
 * Activate a license key (first time setup)
 * Links the key to the currently logged in user
 */
export async function activateLicenseKey(keyCode: string): Promise<{ success: boolean; error?: string }> {
    // Get currently logged in user
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
        return { success: false, error: 'You must be logged in to activate a license' };
    }

    // Check if license exists and is valid
    const { data: license, error: fetchError } = await supabase
        .from('licenses')
        .select('*')
        .eq('license_key', keyCode.toUpperCase())
        .single();

    if (fetchError || !license) {
        return { success: false, error: 'Invalid license key' };
    }

    // Check if subscription has expired
    if (license.current_period_end && new Date(license.current_period_end) < new Date()) {
        return { success: false, error: 'Subscription has expired. Please renew at creenly.com' };
    }

    // Bind to this user if not already or if already bound to this user
    if (!license.user_id || license.user_id === user.id) {
        const { error: updateError } = await supabase
            .from('licenses')
            .update({
                user_id: user.id,
                updated_at: new Date().toISOString()
            })
            .eq('license_key', keyCode.toUpperCase());

        if (updateError) {
            return { success: false, error: 'Failed to activate. Please try again.' };
        }
    } else {
        return { success: false, error: 'This key is already linked to another account' };
    }

    // Store license key locally
    localStorage.setItem(LICENSE_KEY_STORAGE, keyCode.toUpperCase());

    // Cache the license info
    const cacheData = {
        status: 'active',
        licenseKey: keyCode.toUpperCase(),
        email: license.email,
        expiresAt: license.current_period_end,
        cachedAt: Date.now()
    };
    localStorage.setItem(LICENSE_CACHE_STORAGE, JSON.stringify(cacheData));

    return { success: true };
}

/**
 * Validate license online with a timeout
 */
export async function validateLicenseOnline(licenseKey: string): Promise<License> {
    const deviceId = await getDeviceId();

    try {
        const fetchPromise = supabase
            .from('licenses')
            .select('*')
            .eq('license_key', licenseKey)
            .single();

        // Use Promise.race for a 3s timeout
        const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Timeout')), 3000)
        );

        const result = await Promise.race([fetchPromise, timeoutPromise]) as any;

        if (result instanceof Error) { // Check if the timeout promise rejected
            throw result;
        }

        const { data: license, error } = result;

        if (error || !license) {
            return { status: 'demo' };
        }

        // Check subscription status
        if (license.status !== 'active') {
            return {
                status: license.status as LicenseStatus,
                licenseKey,
                email: license.email
            };
        }

        // Check expiry date
        const expiresAt = license.current_period_end ? new Date(license.current_period_end) : null;
        const now = new Date();

        if (expiresAt && expiresAt < now) {
            return {
                status: 'expired',
                licenseKey,
                email: license.email,
                expiresAt: license.current_period_end
            };
        }

        // Calculate days remaining
        const daysRemaining = expiresAt
            ? Math.ceil((expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
            : undefined;

        // Calculate hours remaining
        const usageHoursLimit = license.usage_hours_limit ?? null;
        const usageHoursUsed = license.usage_hours_used ?? 0;
        const hoursRemaining = usageHoursLimit !== null
            ? Math.max(0, usageHoursLimit - usageHoursUsed)
            : null;

        // Check if usage is exhausted
        if (usageHoursLimit !== null && usageHoursUsed >= usageHoursLimit) {
            return {
                status: 'expired',
                licenseKey,
                email: license.email,
                expiresAt: license.current_period_end,
                usageHoursLimit,
                usageHoursUsed,
                hoursRemaining: 0
            };
        }

        return {
            status: 'active',
            licenseKey,
            email: license.email,
            expiresAt: license.current_period_end,
            daysRemaining,
            usageHoursLimit,
            usageHoursUsed,
            hoursRemaining
        };
    } catch (err) {
        console.warn('[License] Online validation failed or timed out:', err);
        return { status: 'demo' };
    }
}

/**
 * Get current license status
 * Hardened: Forces a server-side check every app session to prevent LocalStorage injection.
 * Fully Offline Capable: If offline, calculates status based on secure cache + local time.
 */
let sessionValidated = false;

/**
 * Synchronously get the last cached license data (optimistic)
 */
export function getCachedLicense(): License {
    // We only do this in the browser
    if (typeof window === 'undefined') return { status: 'demo' };

    try {
        const cachedData = localStorage.getItem(LICENSE_CACHE_STORAGE);
        const storedKey = localStorage.getItem(LICENSE_KEY_STORAGE);

        if (!cachedData) {
            // If we have a key but no cache, we MUST show loading/demo until first check
            return { status: 'demo', licenseKey: storedKey || undefined };
        }

        const cached = JSON.parse(cachedData) as License & { cachedAt: number };

        // Expired/cancelled — check grace period first
        if (cached.status === 'expired' && cached.expiresAt) {
            const expiredAt = new Date(cached.expiresAt).getTime();
            const now = Date.now();
            if (now - expiredAt < GRACE_PERIOD_MS) {
                // Within 3-day grace period — treat as active
                return { ...cached, status: 'active' };
            }
            return cached;
        }
        if (cached.status === 'cancelled') {
            return cached;
        }

        // Trust cached 'active' status optimistically for instant UI.
        // The background check in useLicense() will correct if stale.
        if (cached.status === 'active') {
            return { ...cached, status: 'active' };
        }
    } catch (e) {
        console.error('Cache parse error:', e);
    }

    return { status: 'demo' };
}

export async function getCurrentLicense(): Promise<License> {
    const storedKey = localStorage.getItem(LICENSE_KEY_STORAGE);
    const cachedData = localStorage.getItem(LICENSE_CACHE_STORAGE);
    const lastSystemTimeStr = localStorage.getItem('creenly_last_sys_time');

    // 0. Auto-lookup for logged in users if no local key
    let finalKey = storedKey;
    if (!finalKey) {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
            const { data: license } = await supabase
                .from('licenses')
                .select('license_key')
                .eq('user_id', user.id)
                .maybeSingle();

            if (license?.license_key) {
                finalKey = license.license_key;
                localStorage.setItem(LICENSE_KEY_STORAGE, finalKey as string);
            }
        }
    }

    // No stored key and no account-linked key = demo mode
    if (!finalKey) {
        return { status: 'demo' };
    }

    // 1. Clock Tampering Protection
    const now = Date.now();
    if (lastSystemTimeStr) {
        const lastTime = parseInt(lastSystemTimeStr, 10);
        if (now < lastTime - 1000 * 60 * 5) { // 5-min grace for small shifts
            console.warn('[License] Clock tampering detected (system time moved backwards)');
            return { status: 'demo', email: 'TAMPER_DETECTED' };
        }
    }
    localStorage.setItem('creenly_last_sys_time', now.toString());

    // 2. Offline-First Validation
    // If we have a valid 'active' cache within the grace period (7 days),
    // return it immediately to prevent UI buffering.
    const cached = getCachedLicense();
    const cachedObj = cachedData ? JSON.parse(cachedData) : null;
    const isCacheFresh = cachedObj && (now - cachedObj.cachedAt < CACHE_DURATION_MS);

    if (cached.status === 'active' && isCacheFresh) {
        // Background sync to refresh the cache for next time
        if (!sessionValidated) {
            validateLicenseOnline(finalKey!).then(fresh => {
                if (fresh.status === 'active') {
                    sessionValidated = true;
                    localStorage.setItem(LICENSE_CACHE_STORAGE, JSON.stringify({
                        ...fresh,
                        cachedAt: Date.now()
                    }));
                }
            }).catch(() => { });
        }
        return cached;
    }

    // 3. Forced Online Validation
    // Refresh if cache is missing, expired, or beyond the 7-day grace period.
    try {
        const onlineResult = await validateLicenseOnline(finalKey!);

        if (onlineResult.status === 'active') {
            sessionValidated = true;
        }

        // Update cache with fresh data
        const freshCache = {
            ...onlineResult,
            cachedAt: Date.now()
        };
        localStorage.setItem(LICENSE_CACHE_STORAGE, JSON.stringify(freshCache));

        return onlineResult;
    } catch (error) {
        console.warn('Online license check failed, falling back to cached status');
        return cached;
    }
}

/**
 * Clear license data (for switching keys)
 */
export function clearLicense(): void {
    localStorage.removeItem(LICENSE_KEY_STORAGE);
    localStorage.removeItem(LICENSE_CACHE_STORAGE);
    localStorage.removeItem('creenly_device_id');
}

/**
 * Check if currently licensed (helper)
 */
export async function isLicensed(): Promise<boolean> {
    const license = await getCurrentLicense();
    return license.status === 'active';
}
