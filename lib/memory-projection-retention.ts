import type { MemoryConfig, MemoryEntry } from "./memory-types";
import type { NativeTimelineEntry, RecentBlock, UnifiedRecentItem } from "./short-term-assembler";
import { isAutomaticMemoryEvent, memoryEventVersion, timelineEntryKey } from "./memory-classification";
import { pruneSummarizedRaw } from "./memory-raw-retention";

/** Apply chat's coverage rules to one recipient's already selected records.
 * Sort only for retention counting. Callers preserve their own display order. */
export function retainedTimeline(
  events: NativeTimelineEntry[], actor: string, recalled: MemoryEntry[], config: MemoryConfig, app: string,
): Set<NativeTimelineEntry> {
  if (!recalled.length || !events.length) return new Set(events);
  const ordered = [...events].sort((a,b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const rows: UnifiedRecentItem[] = ordered.map(e => ({
    kind: "event", entryId: e.id, sourceApp: e.sourceApp, sourceTag: e.sourceDetail || e.sourceApp,
    timestamp: e.timestamp, text: e.content, rawKey: timelineEntryKey(e), rawVersion: memoryEventVersion(e),
    daily: isAutomaticMemoryEvent(e), memoryEventGroup: e.memoryEventGroup, memoryCountGroup: e.memoryCountGroup,
    memoryStream: e.memoryStream, memorySide: e.memorySide, memoryUnits: e.memoryUnits,
    knownByCharacterIds: e.knownByCharacterIds,
  }));
  const kept = new Set(pruneSummarizedRaw(rows, [], [{id: actor, entries: recalled}], config, app));
  return new Set(ordered.filter((_, index) => kept.has(rows[index])));
}

export function retainedBlockText(
  blocks: RecentBlock[], actor: string, recalled: MemoryEntry[], config: MemoryConfig, app: string, separator: string,
): string {
  const kept = retainedTimeline(blocks.flatMap(b => b.retentionEntries || []), actor, recalled, config, app);
  return blocks.map(block => {
    if (!block.retentionEntries) return block.content;
    return block.retentionEntries.filter(e => kept.has(e)).map(e => e.content).join("\n\n");
  }).filter(Boolean).join(separator);
}
