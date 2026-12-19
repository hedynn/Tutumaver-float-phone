// lib/settings-db.ts
// IndexedDB persistence for presets, world books, and regex configs.
// Same pattern as chat-db.ts: in-memory cache + async fire-and-forget writes.

import Dexie from "dexie";
import { migrateLegacyTables } from "./legacy-table-migration";
import type { PresetConfig, WorldBookConfig, RegexConfig } from "./settings-types";

// ── Database Schema ──────────────────────────────

class SettingsDatabase extends Dexie {
    presets!: Dexie.Table<PresetConfig, string>;
    worldBooks!: Dexie.Table<WorldBookConfig, string>;
    regexes!: Dexie.Table<RegexConfig, string>;

    constructor() {
        super("AiPhoneSettingsDB");
        this.version(1).stores({
            presets: "id",
            worldBooks: "id",
            regexes: "id",
        });
    }
}

const settingsDb = new SettingsDatabase();

// ── localStorage keys (for migration) ──

const LS_PRESETS_KEY = "ai_phone_presets_v1";
const LS_WORLDBOOKS_KEY = "ai_phone_worldbooks_v1";
const LS_REGEXES_KEY = "ai_phone_regexes_v1";
const LS_MIGRATED_FLAG = "ai_phone_settings_idb_migrated_v1";

// ── In-memory caches ──

let _presets: PresetConfig[] | null = null;
let _worldBooks: WorldBookConfig[] | null = null;
let _regexes: RegexConfig[] | null = null;
let _hydrated = false;
let _presetsWriteQueue: Promise<void> = Promise.resolve();

let pendingLoad: Promise<void> | null = null;

export function hydrateSettingsDb(): Promise<void> {
    if (_hydrated || typeof window === "undefined") return Promise.resolve();
    return pendingLoad ??= readSettings().finally(() => { pendingLoad = null; });
}

async function readSettings(): Promise<void> {
    await migrateLegacyTables(settingsDb, LS_MIGRATED_FLAG, [
        { key: LS_PRESETS_KEY, table: settingsDb.presets },
        { key: LS_WORLDBOOKS_KEY, table: settingsDb.worldBooks },
        { key: LS_REGEXES_KEY, table: settingsDb.regexes },
    ]);
    // Publish all three caches together. Never interpret an I/O error as a new installation.
    for (let attempt = 0; ; attempt++) {
        try {
            const [presets, books, regexes] = await Promise.all([
                settingsDb.presets.toArray(), settingsDb.worldBooks.toArray(), settingsDb.regexes.toArray(),
            ]);
            _presets = presets;
            _worldBooks = books;
            _regexes = regexes;
            _hydrated = true;
            return;
        } catch (error) {
            if (attempt >= 2) throw error;
            await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
        }
    }
}

export function isSettingsHydrated(): boolean {
    return _hydrated;
}

// ── Sync reads from cache ──

export function readPresetsCache(): PresetConfig[] {
    return _presets ?? [];
}

export function readWorldBooksCache(): WorldBookConfig[] {
    return _worldBooks ?? [];
}

export function readRegexesCache(): RegexConfig[] {
    return _regexes ?? [];
}

// ── Writes: update cache + async persist ──

// clear + bulkPut are wrapped in a single transaction so a crash/close between
// them can never leave the store emptied. (Matches dbReplaceContacts in chat-db.)
function persistPresetsSnapshot(presets: PresetConfig[]): Promise<void> {
    return settingsDb.transaction("rw", settingsDb.presets, async () => {
        await settingsDb.presets.clear();
        await settingsDb.presets.bulkPut(presets);
    });
}

function enqueuePresetsPersist(presets: PresetConfig[], warnInQueue: boolean): Promise<void> {
    const task = _presetsWriteQueue.then(() => persistPresetsSnapshot(presets));
    _presetsWriteQueue = task.catch(err => {
        if (warnInQueue) console.warn("[SettingsDB] save presets failed:", err);
    });
    return task;
}

export function writePresetsCache(presets: PresetConfig[]): void {
    if (!_hydrated) return;
    _presets = presets;
    void enqueuePresetsPersist(presets, true);
}

export async function writePresetsCacheAsync(presets: PresetConfig[]): Promise<void> {
    if (!_hydrated) throw new Error("设置读取尚未完成，已暂停保存");
    _presets = presets;
    try {
        await enqueuePresetsPersist(presets, false);
    } catch (err) {
        console.warn("[SettingsDB] save presets failed:", err);
        throw err;
    }
}

export function writeWorldBooksCache(books: WorldBookConfig[]): void {
    if (!_hydrated) return;
    _worldBooks = books;
    settingsDb.transaction("rw", settingsDb.worldBooks, async () => {
        await settingsDb.worldBooks.clear();
        await settingsDb.worldBooks.bulkPut(books);
    }).catch(err => console.warn("[SettingsDB] save worldBooks failed:", err));
}

export function writeRegexesCache(regexes: RegexConfig[]): void {
    if (!_hydrated) return;
    _regexes = regexes;
    settingsDb.transaction("rw", settingsDb.regexes, async () => {
        await settingsDb.regexes.clear();
        await settingsDb.regexes.bulkPut(regexes);
    }).catch(err => console.warn("[SettingsDB] save regexes failed:", err));
}
