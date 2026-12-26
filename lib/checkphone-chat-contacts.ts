import { loadCharacters } from "./character-storage";
import { characterChatFriends, getCharacterWorldGroup } from "./character-world-storage";
import { resolveChatCharacterDisplayName } from "./chat-profile-storage";
import { loadChatContacts, loadChatSessions } from "./chat-storage";
import { resolveUserIdentity } from "./settings-storage";
import { isUserCommunicationName } from "./checkphone-communications";
import { isGeneratedRow } from "./checkphone-history";
import { userKnowledgeLevel } from "./user-knowledge";
import { userRelationNode } from "./relation-policy";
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
  const roster = captureContactNoteRoster(owner);
  const noteMap = new Map((Array.isArray(payload.verifiedContactNotes) ? payload.verifiedContactNotes : []).filter(r => r && typeof r.note === "string").map(r => [r.key,r.note]));
  const noteFor = (personId: string) => { const key = roster.find(r => r.personId === personId)?.key; return key ? noteMap.get(key) || "" : ""; };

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
      tagLabel: "真实联系人", relationLabel: roster.find(r => r.personId === "user")?.relation || "", recentLabel: conversation?.timeLabel ?? "", note: noteFor("user"),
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
      recentLabel: conversation?.timeLabel || metadata?.recentLabel || "", note: noteFor(id) || metadata?.note || "",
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

export type ContactNoteRosterRow = { slot: string; key: string; name: string; relation: string; personId: string };

/** Only current verified identities, with a per-request opaque slot. */
export function captureContactNoteRoster(owner: string): ContactNoteRosterRow[] {
  const chars = loadCharacters(), character = chars.find(c => c.id === owner), world = getCharacterWorldGroup(owner);
  const user = resolveUserIdentity(owner, "checkphone");
  const confirmed: Array<Omit<ContactNoteRosterRow, "slot">> = [];
  const knowledge = user && character ? userKnowledgeLevel(character, user.id) : "";
  const relationFor = (id: string) => world?.relations.find(r => r.fromCharacterId === id && r.toCharacterId === owner)?.label
    ?? world?.relations.find(r => r.bidirectional && r.fromCharacterId === owner && r.toCharacterId === id)?.label ?? "";
  if (user?.id && character && loadChatContacts().some(c => c.characterId === owner)) {
    confirmed.push({ key: JSON.stringify(["user", user.id, knowledge]), name: user.name || "用户", relation: relationFor(userRelationNode(user.id)), personId: "user" });
  }
  const members = new Set(world?.memberIds ?? []);
  for (const c of chars) if (c.id !== owner && members.has(c.id) && characterChatFriends(owner, c.id)) {
    confirmed.push({ key: JSON.stringify(["character", c.id, user?.id ?? "", knowledge]), name: c.name, relation: relationFor(c.id), personId: c.id });
  }
  return confirmed.map((row, i) => ({ ...row, slot: "R" + (i + 1) }));
}

export function contactNotePrompt(roster: readonly ContactNoteRosterRow[], historical = false): string {
  if (!roster.length) return "";
  return [
    "仅聊天APP的可选真实联系人备注补充，不替代原本的聊天分区和 NPC 补充内容。不要新建联系人，不生成任何真实联系人的虚构会话或改写好友关系。",
    "对下面已核验的身份，可根据此角色已知的真实关系、现有交流和记忆填写自然、具体的通讯录备注；不得杜撰事实、秘密或抄录私聊正文；其他好友备注不要包含用户私聊里的个人或亲密信息。不确定就省略。此前 NPC 补充联系人规则仍适用。只使用以下编号，不使用姓名作键：",
    historical ? "回忆备注只根据所选时段内角色已知的身份、关系及交流内容，不使用现在才发生的事情。名字仅用来识别既有联系人，不确定历史关系时不杜撰。" : "",
    ...roster.map(r => r.slot + "：" + r.name + (!historical && r.relation ? "（" + r.relation + "）" : "")),
    "每条用独立块：", "#真实联系人备注1", "[联系人键]R1", "[备注]<具体且符合已知关系的备注>",
    "仅写有依据的备注，所有条目均属于聊天APP自己的分区；继续完成本轮原有输出要求。",
  ].join("\n");
}

/** Omission is not deletion. Only currently authorized identity keys may survive. */
export function mergeVerifiedContactNotes(
  owner: string,
  previous: CheckPhoneChatPayload | null | undefined,
  started: readonly ContactNoteRosterRow[],
  returned: readonly {slot:string;note:string}[],
  preserveExisting = false,
): NonNullable<CheckPhoneChatPayload["verifiedContactNotes"]> {
  const live = captureContactNoteRoster(owner);
  const allowed = new Set(live.map(r => r.key)), result = new Map<string,string>();
  for (const row of Array.isArray(previous?.verifiedContactNotes) ? previous.verifiedContactNotes : []) {
    if (row && allowed.has(row.key) && typeof row.note === "string" && row.note.trim()) result.set(row.key, row.note.trim());
  }
  // Preserve old official generated metadata on refresh, without reviving NPC rows.
  if (previous && Array.isArray(previous.contacts) && Array.isArray(previous.conversations)) {
    const old = projectCheckPhoneChatContacts(owner, previous);
    for (const r of live) {
      const note = old.find(x => x.personId === r.personId)?.note?.trim();
      if (note && r.personId !== "user" && !result.has(r.key)) result.set(r.key, note);
    }
  }
  const bySlot = new Map(started.map(r => [r.slot, r.key]));
  const seen = new Map<string,number>();
  for (const r of returned) seen.set(r.slot, (seen.get(r.slot) ?? 0) + 1);
  for (const r of returned) {
    const key = bySlot.get(r.slot);
    if (key && allowed.has(key) && seen.get(r.slot) === 1 && r.note.trim() && (!preserveExisting || !result.has(key))) result.set(key, r.note.trim());
  }
  return [...result].map(([key,note]) => ({key,note}));
}
