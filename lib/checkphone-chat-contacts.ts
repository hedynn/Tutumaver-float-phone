import { loadCharacters } from "./character-storage";
import { characterChatFriends, getCharacterWorldGroup } from "./character-world-storage";
import { resolveChatCharacterDisplayName } from "./chat-profile-storage";
import { loadChatContacts, loadChatSessions } from "./chat-storage";
import { resolveUserIdentity } from "./settings-storage";
import { isUserCommunicationName } from "./checkphone-communications";
import { isGeneratedRow } from "./checkphone-history";
import type { CheckPhoneChatPayload, CheckPhoneChatContact } from "./checkphone-config";

const key = (name: string) => name.normalize("NFKC").replace(/[\s+()（），,]/g, "").toLowerCase();

/** Read-only directory. Never save these projected rows into generated snapshots. */
export function projectCheckPhoneChatContacts(owner: string, payload: CheckPhoneChatPayload): CheckPhoneChatContact[] {
  const characters = loadCharacters();
  const sessions = loadChatSessions();
  const contacts = loadChatContacts();
  const user = resolveUserIdentity(owner, "checkphone");
  const userSession = sessions.find(s => !s.isGroup && s.contactId === owner);
  const world = getCharacterWorldGroup(owner);
  const ownerFriends = new Set((world?.memberIds ?? []).filter(id => id !== owner && characterChatFriends(owner, id)));
  const result = new Map<string, CheckPhoneChatContact>();

  // Match all known aliases, but don't guess which card a shared display name means.
  const aliases = new Map<string, Set<string>>();
  for (const c of characters) {
    for (const name of [c.id, c.name, c.wechatID, resolveChatCharacterDisplayName(c), ...contacts.filter(x => x.characterId === c.id).map(x => x.nickname), ...sessions.filter(s => !s.isGroup && s.contactId === c.id).map(s => s.alias)]) {
      if (!name || !key(name)) continue;
      const ids = aliases.get(key(name)) ?? new Set<string>();
      ids.add(c.id);
      aliases.set(key(name), ids);
    }
  }
  const identifyUncached = (name: string) => {
    const normalized = key(name);
    if (!normalized || isUserCommunicationName(owner, name) || normalized === key(userSession?.characterRemarkForUser ?? "")) return null;
    const matching = aliases.get(normalized);
    if (!matching) return { type: "npc" as const, id: normalized };
    if (matching.size !== 1) return null;
    const id = [...matching][0];
    return ownerFriends.has(id) ? { type: "character" as const, id } : null;
  };

  const identities = new Map<string, ReturnType<typeof identifyUncached>>();
  const identify = (name: string) => {
    if (!identities.has(name)) identities.set(name, identifyUncached(name));
    return identities.get(name) ?? null;
  };

  if (contacts.some(c => c.characterId === owner)) {
    const conversation = payload.conversations.find(c => c.id === `real_conv_${userSession?.id}`);
    result.set("user", {
      id: "real_contact_user", personId: "user", name: userSession?.characterRemarkForUser?.trim() || user?.name?.trim() || "用户",
      tagLabel: "真实联系人", relationLabel: "", recentLabel: conversation?.timeLabel ?? "", note: "",
    });
  }
  const addCharacter = (id: string, metadata?: CheckPhoneChatContact) => {
    const c = characters.find(c => c.id === id);
    if (!c || !ownerFriends.has(id)) return;
    const relation = world?.relations.find(r => r.fromCharacterId === id && r.toCharacterId === owner)
      ?? world?.relations.find(r => r.bidirectional && r.fromCharacterId === owner && r.toCharacterId === id);
    const conversation = payload.conversations.find(row => identify(row.name)?.id === id);
    result.set(`character:${id}`, {
      id: `real_contact_character:${id}`, personId: id,
      name: c.name, tagLabel: metadata?.tagLabel || "好友", relationLabel: relation?.label || metadata?.relationLabel || "",
      recentLabel: conversation?.timeLabel || metadata?.recentLabel || "", note: metadata?.note || "",
    });
  };
  // Explicit NPC contacts remain manageable; official identity-backed rows are protected.
  // If an NPC row is removed, surviving private chats may
  // still supply a read-only directory row. Never delete a conversation with a contact.
  for (const row of payload.contacts) {
    if (!isGeneratedRow(row.id)) continue;
    const identity = identify(row.name);
    if (!identity) continue;
    const rowKey = `${identity.type}:${identity.id}`;
    if (result.has(rowKey)) continue;
    if (identity.type === "character") addCharacter(identity.id, row);
    else result.set(rowKey, row);
  }
  for (const id of ownerFriends) if (!result.has(`character:${id}`)) addCharacter(id);
  for (const row of payload.conversations) {
    if (!row.messages.length || row.id.startsWith("real_conv_")) continue;
    const identity = identify(row.name);
    if (!identity || identity.type !== "npc" || result.has(`npc:${identity.id}`)) continue;
    result.set(`npc:${identity.id}`, {
      id: `real_contact_npc:${encodeURIComponent(identity.id)}`, name: row.name, tagLabel: row.tagLabel || "联系人",
      relationLabel: "", recentLabel: row.timeLabel, note: "",
    });
  }
  return [...result.values()];
}
