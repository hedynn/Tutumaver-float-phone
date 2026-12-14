import { kvInitializeGroup, hydrateKvDb, kvGet, kvSet, registerKvMigration } from "./kv-db";

function emit(eventName: string, detail?: unknown) {
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(eventName, { detail }));
    }
}

function readJson<T>(key: string, fallback: T): T {
    try {
        const raw = kvGet(key);
        if (raw) return JSON.parse(raw) as T;
    } catch { /* ignore */ }
    return fallback;
}

function writeJson(key: string, value: unknown): void {
    kvSet(key, JSON.stringify(value));
}

export const LETTERS_CHANGED_EVENT = "time-letters-changed";
export const LETTERS_ID = "character-time-companion";


export const LETTERS_CONFIG = "time_letters_config_v1";
export const LETTERS_DATA = "time_letters_data_v1";
const CONFIG = LETTERS_CONFIG;
const DATA = LETTERS_DATA;
const LEGACY_DATA = "chat_plugin_data_v1:" + LETTERS_ID;
const INSTALLS = "chat_plugins_v3";
registerKvMigration(INSTALLS);
registerKvMigration(LEGACY_DATA);

function previousInstall() {
    const list = readJson<Array<{manifest?: {id?:string}; enabled?:boolean; settings?:Record<string,unknown>}>>(INSTALLS, []);
    return Array.isArray(list) ? list.find(item => item?.manifest?.id === LETTERS_ID) : undefined;
}
registerKvMigration(CONFIG);
registerKvMigration(DATA);

type LettersConfig = { enabled: boolean; settings: Record<string, unknown>; migrated: boolean };
export function lettersConfig(): LettersConfig | null {
    return readJson<LettersConfig | null>(CONFIG, null);
}
export function lettersEnabled() {
    return lettersConfig()?.enabled ?? previousInstall()?.enabled === true;
}
let initializing: Promise<void> | undefined;
export function prepareLetters() {
    return initializing ??= initializeLetters().finally(() => { initializing = undefined; });
}
async function initializeLetters() {
    await hydrateKvDb();
    if (kvGet(CONFIG) !== null) {
        if (!lettersConfig() || kvGet(DATA) === null) throw new Error("时间来信数据不完整");
        return;
    }
    const previous = previousInstall();
    const raw = kvGet(LEGACY_DATA);
    if (!previous && raw === null) return;
    const data = JSON.parse(raw ?? "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("无法读取旧记录");
    const config: LettersConfig = { enabled: previous?.enabled === true, settings: previous?.settings ?? {}, migrated: true };
    await kvInitializeGroup([{ key: CONFIG, value: JSON.stringify(config) }, { key: DATA, value: raw ?? "{}" }]);
}
export async function setNativeLetters(enabled: boolean) {
    await prepareLetters();
    if (!lettersConfig()) {
        await kvInitializeGroup([{ key: CONFIG, value: JSON.stringify({enabled,settings:{},migrated:false}) }, {key: DATA,value:"{}"}]);
    }
    kvSet(CONFIG, JSON.stringify({...lettersConfig(), enabled}));
    emit(LETTERS_CHANGED_EVENT);
}
export async function resetLettersPreferences() {
    await setNativeLetters(false);
    const data = readLettersData();
    const state = data["character-time-state-v2"];
    if (state && typeof state === "object") {
        data["character-time-state-v2"] = {...state, roleSettings: {}};
        writeLettersData(data);
    }
    writeJson(CONFIG, {...lettersConfig(), enabled: false, settings: {}});
}

export function setLettersSetting(key: string, value: unknown) {
    const config = lettersConfig();
    if (!config) throw new Error("时间来信未初始化");
    config.settings[key] = value;
    writeJson(CONFIG, config);
}
export function readLettersData(): Record<string, unknown> {
    const raw = kvGet(DATA);
    if (raw === null) throw new Error("时间来信数据未就绪");
    return JSON.parse(raw);
}
export function writeLettersData(data: Record<string, unknown>) {
    writeJson(DATA, data);
}
