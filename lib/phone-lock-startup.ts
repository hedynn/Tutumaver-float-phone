import { loadPhoneLock, resolvePhoneLockWallpaper, type PhoneLockConfig } from './phone-lock';
import { readThemeProfile } from './theme-storage';
import { getChatImageFromIndexedDB } from './chat-asset-storage';

export type PreparedPhoneLock = { config: PhoneLockConfig; wallpaper: string; source?: string };

// Call after KV hydration, before mounting the desktop or its lock screen.
export async function preparePhoneLockForFirstPaint(): Promise<PreparedPhoneLock> {
    const config = loadPhoneLock();
    if (!config.enabled) return { config, wallpaper: '' };

    // PhoneLockClock remeasures on loadingdone, so a slow font need not block entry.
    if (typeof document !== 'undefined') {
        void document.fonts?.load('500 120px PhoneClockVariable', '0123456789:').catch(() => []);
    }
    let wallpaper = '';
    let source = '';
    try {
        const preference = readThemeProfile().cssOverrides['--phone-appearance'];
        const night = preference === 'night' || (preference === 'system' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches);
        source = resolvePhoneLockWallpaper(config, night);
        wallpaper = /^(data:|https?:|blob:)/.test(source)
            ? source
            : source ? await getChatImageFromIndexedDB(source) || '' : '';
        if (wallpaper) {
            const image = new Image();
            const loaded = new Promise<void>((resolve, reject) => {
                image.onload = () => resolve();
                image.onerror = () => reject(new Error('Lock wallpaper unavailable'));
            });
            image.src = wallpaper;
            await loaded;
            if (typeof image.decode === 'function') await image.decode();
        }
    } catch (error) {
        console.warn('[PhoneLock] wallpaper preload failed:', error);
        wallpaper = '';
    }

    return { config, wallpaper, source };
}
