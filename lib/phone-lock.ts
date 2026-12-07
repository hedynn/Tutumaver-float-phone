import { kvGet, kvSet, registerKvMigration } from './kv-db';
const KEY = 'ai_phone_lock_v1';
registerKvMigration(KEY);
export type PhoneLockConfig = {
    enabled: boolean;
    pinHash: string;
    pinLength: number;
    wallpaper: string;
    nightWallpaper?: string;
    clockFont?: "apple" | "rounded" | "classic" | "serif";
    clockFollowGlobalFont?: boolean;
    clockWeight?: 300 | 400 | 600 | 800;
    clockSize?: number;
    /** 100 keeps the original aspect ratio; 450 stretches vertically to 4.5×. */
    clockStretch?: number;
    /** Vertical placement, in logical pixels from the original position. */
    clockOffsetY?: number;
    clockOpacity?: number;
    clockTint?: string;
    hour12?: boolean;
    dateLocale?: 'zh-CN' | 'ko-KR' | 'ja-JP' | 'en-US';
    showLunar?: boolean;
};
export function loadPhoneLock(): PhoneLockConfig { try {
    return { enabled: true, pinHash: '', pinLength: 6, wallpaper: '', ...JSON.parse(kvGet(KEY) || '{}') };
}
catch {
    return { enabled: true, pinHash: '', pinLength: 6, wallpaper: '' };
} }
export function savePhoneLock(c: PhoneLockConfig) { kvSet(KEY, JSON.stringify(c)); }
export async function hashPhonePin(pin: string) { const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('float-lock-v1:' + pin)); return Array.from(new Uint8Array(bytes), v => v.toString(16).padStart(2, '0')).join(''); }

export function resolvePhoneLockWallpaper(config: PhoneLockConfig, night: boolean): string {
    return (night && config.nightWallpaper) || config.wallpaper || '';
}
export function formatPhoneLockDate(date: Date, config?: PhoneLockConfig) {
    const locale = config?.dateLocale || 'zh-CN';
    let label: string;
    if (locale === 'zh-CN') {
        const month = String(date.getMonth()+1).padStart(2,'0'), day = String(date.getDate()).padStart(2,'0');
        label = `${date.getFullYear()}年${month}月${day}日  星期${'日一二三四五六'[date.getDay()]}`;
    } else {
        try { label = new Intl.DateTimeFormat(locale, {month:'long',day:'numeric',weekday:'long'}).format(date); }
        catch { label = date.toLocaleDateString(); }
    }
    if (config?.showLunar) {
        try { label += '  ' + new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {month:'long',day:'numeric'}).format(date); } catch {}
    }
    return label;
}

/** Prefer the platform's rounded clock face and fall back to the bundled font. */
export function lockClockFont(_font?:PhoneLockConfig["clockFont"]):string {
 return 'ui-rounded,-apple-system,BlinkMacSystemFont,PhoneClockVariable,system-ui,sans-serif';
}
export function lockClockWeight(config:Pick<PhoneLockConfig,"clockWeight">):number {
 return config.clockWeight??600;
}
