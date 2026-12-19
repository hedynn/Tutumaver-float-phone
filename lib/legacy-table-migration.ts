import type Dexie from "dexie";

type LegacyTable = { key: string; table: Dexie.Table<{ id: string }, string> };

// Old releases could commit one table, then stop before the next. Never replace
// a row already in IndexedDB with its older localStorage copy.
export async function migrateLegacyTables(db: Dexie, flag: string, tables: LegacyTable[]) {
    const storage = window.localStorage;
    const marked = Boolean(storage.getItem(flag));
    const sources = tables.map(({ key, table }) => ({ key, table, raw: storage.getItem(key) }));
    if (!sources.some(source => source.raw !== null)) {
        if (!marked) markComplete(storage, flag);
        return;
    }

    await db.transaction("rw", tables.map(source => source.table), async () => {
        for (const { table, raw } of sources) {
            if (raw === null) continue;
            // The flag can predate a complete migration. Check individual IDs
            // even if newer messages or sessions have already been added.
            const rows: unknown = JSON.parse(raw);
            if (!Array.isArray(rows) || rows.some(row => !row || typeof row.id !== "string" || !row.id)) {
                throw new Error(`旧版数据无法读取，已保留原件（${table.name}）`);
            }
            if (!rows.length) continue;
            // Bound the number of old messages read at once on mobile Safari.
            for (let offset = 0; offset < rows.length; offset += 500) {
                const chunk = rows.slice(offset, offset + 500);
                const existing = await table.bulkGet(chunk.map(row => row.id));
                const missing = chunk.filter((_, index) => !existing[index]);
                if (missing.length) await table.bulkPut(missing);
            }
        }
    });
    // Only clean up bytes included in this transaction, after commit.
    for (const { key, raw } of sources) {
        if (raw !== null && storage.getItem(key) === raw) storage.removeItem(key);
    }
    markComplete(storage, flag);
}

function markComplete(storage: Storage, flag: string) {
    try { storage.setItem(flag, "1"); }
    catch (error) { console.warn("本地迁移标记写入失败", error); }
}
