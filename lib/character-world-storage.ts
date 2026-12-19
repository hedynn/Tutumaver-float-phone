import { isUserKnowledgeLevel } from "./user-knowledge";
import { loadUserIdentities, resolveUserIdentity } from "./settings-storage";
import { normalizeRelationKind, relationPolicyText, userIdentityFromNode, userRelationNode, type RelationKind } from "./relation-policy";
import { loadCharacters } from "./character-storage";
import { loadChatContacts } from "./chat-storage";
import { kvGet, kvSet, registerKvMigration } from "./kv-db";
import type { Character } from "./character-types";
import type { MomentComment, MomentLike, MomentPost } from "./moments-types";

const CHARACTER_WORLDS_KEY = "ai_phone_character_worlds_v1";
export const CHARACTER_WORLDS_UPDATED_EVENT = "character-worlds-updated";
export const DEFAULT_CHARACTER_WORLD_ID = "world_default";

registerKvMigration(CHARACTER_WORLDS_KEY);

export type CharacterWorldRelation = {
    id: string;
    fromCharacterId: string;
    toCharacterId: string;
    label: string;
    bidirectional?: boolean;
    locked?: boolean;
    kind?: RelationKind;
    createdAt?: string;
    /** Only the card that created this relation may undo it on deletion. */
    sourceMessageId?: string;
};

export type CharacterWorldGroup = {
    id: string;
    name: string;
    description: string;
    memberIds: string[];
    relations: CharacterWorldRelation[];
    chatFriendPairs?: Record<string, { enabled: boolean; sourceMessageId?: string }>;
    userCards?: Record<string, { x: number; y: number }>;
    legacyUserRelationsMigrated?: string[];
    createdAt: string;
    updatedAt: string;
};

function isBrowser(): boolean {
    return typeof window !== "undefined";
}

function generateId(prefix: string): string {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function dispatchUpdated(): void {
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(CHARACTER_WORLDS_UPDATED_EVENT));
    }
}

function createDefaultGroup(memberIds: string[], now = new Date().toISOString()): CharacterWorldGroup {
    return {
        id: DEFAULT_CHARACTER_WORLD_ID,
        name: "默认世界",
        description: "",
        memberIds,
        relations: [],
        createdAt: now,
        updatedAt: now,
    };
}

function parseGroups(raw: string | null): CharacterWorldGroup[] {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function normalizeGroups(groups: CharacterWorldGroup[], characters: Character[]): { groups: CharacterWorldGroup[]; changed: boolean } {
    const now = new Date().toISOString();
    const validIds = new Set(characters.map(character => character.id));
    const identities = loadUserIdentities();
    const validUserNodes = new Set(identities.map(identity => userRelationNode(identity.id)));
    const assigned = new Set<string>();
    let changed = false;

    let normalized = groups
        .filter(group => group && typeof group.id === "string" && typeof group.name === "string")
        .map((group): CharacterWorldGroup => {
            const members: string[] = [];
            for (const memberId of Array.isArray(group.memberIds) ? group.memberIds : []) {
                if (!validIds.has(memberId) || assigned.has(memberId)) {
                    changed = true;
                    continue;
                }
                assigned.add(memberId);
                members.push(memberId);
            }

            const memberSet = new Set(members);
            const relations = (Array.isArray(group.relations) ? group.relations : [])
                .filter(relation => (
                    relation
                    && typeof relation.id === "string"
                    && typeof relation.fromCharacterId === "string"
                    && typeof relation.toCharacterId === "string"
                    && typeof relation.label === "string"
                    && relation.label.trim()
                    && (memberSet.has(relation.fromCharacterId) || validUserNodes.has(relation.fromCharacterId))
                    && (memberSet.has(relation.toCharacterId) || validUserNodes.has(relation.toCharacterId))
                    && !(validUserNodes.has(relation.fromCharacterId) && validUserNodes.has(relation.toCharacterId))
                    && relation.fromCharacterId !== relation.toCharacterId
                ))
                .map(relation => ({
                    ...relation,
                    label: relation.label.trim(),
                    bidirectional: relation.bidirectional === true,
                    locked: relation.locked === true,
                    kind: normalizeRelationKind(relation.kind),
                }));

            if (relations.length !== (Array.isArray(group.relations) ? group.relations.length : 0)) changed = true;

            return {
                id: group.id,
                name: group.name.trim() || "未命名世界",
                description: typeof group.description === "string" ? group.description.trim() : "",
                memberIds: members,
                relations,
                chatFriendPairs: Object.fromEntries(Object.entries(group.chatFriendPairs || {}).filter(([key,value])=>{try{const ids=JSON.parse(key);return Array.isArray(ids)&&ids.length===2&&ids[0]!==ids[1]&&ids.every(id=>memberSet.has(id))&&typeof value?.enabled==="boolean";}catch{return false;}})),
                userCards: Object.fromEntries(Object.entries(group.userCards || {}).filter(([id, pos]) => validUserNodes.has(userRelationNode(id)) && Number.isFinite(pos?.x) && Number.isFinite(pos?.y))),
                legacyUserRelationsMigrated: Array.isArray(group.legacyUserRelationsMigrated) ? group.legacyUserRelationsMigrated : [],
                createdAt: group.createdAt || now,
                updatedAt: group.updatedAt || now,
            };
        });

    if (normalized.length === 0) {
        changed = true;
        normalized = [createDefaultGroup(characters.map(character => character.id), now)];
        characters.forEach(character => assigned.add(character.id));
    }

    let defaultGroup = normalized.find(group => group.id === DEFAULT_CHARACTER_WORLD_ID);
    if (!defaultGroup) {
        changed = true;
        defaultGroup = createDefaultGroup([], now);
        normalized = [defaultGroup, ...normalized];
    }

    const missingIds = characters.map(character => character.id).filter(id => !assigned.has(id));
    if (missingIds.length > 0) {
        changed = true;
        defaultGroup.memberIds = [...defaultGroup.memberIds, ...missingIds];
        defaultGroup.updatedAt = now;
    }

    const allMigrated = new Set(normalized.flatMap(g => g.legacyUserRelationsMigrated || []));
    for (const group of normalized) {
        const migrated = new Set(group.legacyUserRelationsMigrated || []);
        for (const character of characters.filter(c => group.memberIds.includes(c.id))) {
            const label = character.userRelationship?.trim();
            if (!label || isUserKnowledgeLevel(label) || allMigrated.has(character.id)) continue;
            const identity = character.legacyUserRelationshipIdentityId ? identities.find(i=>i.id===character.legacyUserRelationshipIdentityId) : resolveUserIdentity(character.id, "chat");
            if (!identity) continue;
            group.relations.push({ id: `legacy-user-${character.id}-${identity.id}`, fromCharacterId: character.id, toCharacterId: userRelationNode(identity.id), label, bidirectional: true, locked: character.userRelationshipLocked === true });
            migrated.add(character.id); allMigrated.add(character.id); changed = true;
        }
        group.legacyUserRelationsMigrated = [...migrated];
    }
    return { groups: normalized, changed };
}

export function loadCharacterWorldGroups(): CharacterWorldGroup[] {
    const characters = loadCharacters();
    const { groups, changed } = normalizeGroups(parseGroups(kvGet(CHARACTER_WORLDS_KEY)), characters);
    if (changed && isBrowser()) {
        kvSet(CHARACTER_WORLDS_KEY, JSON.stringify(groups));
    }
    return groups;
}

export function saveCharacterWorldGroups(groups: CharacterWorldGroup[]): void {
    const { groups: normalized } = normalizeGroups(groups, loadCharacters());
    if (!isBrowser()) return;
    kvSet(CHARACTER_WORLDS_KEY, JSON.stringify(normalized));
    dispatchUpdated();
}

export function createCharacterWorldGroup(name: string): CharacterWorldGroup {
    const groups = loadCharacterWorldGroups();
    const now = new Date().toISOString();
    const group: CharacterWorldGroup = {
        id: generateId("world"),
        name: name.trim() || "新的世界",
        description: "",
        memberIds: [],
        relations: [],
        createdAt: now,
        updatedAt: now,
    };
    saveCharacterWorldGroups([...groups, group]);
    return group;
}

export function renameCharacterWorldGroup(groupId: string, name: string): void {
    const now = new Date().toISOString();
    saveCharacterWorldGroups(loadCharacterWorldGroups().map(group =>
        group.id === groupId
            ? { ...group, name: name.trim() || group.name, updatedAt: now }
            : group
    ));
}

export function updateCharacterWorldDescription(groupId: string, description: string): void {
    const now = new Date().toISOString();
    saveCharacterWorldGroups(loadCharacterWorldGroups().map(group =>
        group.id === groupId
            ? { ...group, description, updatedAt: now }
            : group
    ));
}

export function deleteCharacterWorldGroup(groupId: string): void {
    if (groupId === DEFAULT_CHARACTER_WORLD_ID) return;
    const groups = loadCharacterWorldGroups();
    const target = groups.find(group => group.id === groupId);
    if (!target) return;
    const now = new Date().toISOString();
    saveCharacterWorldGroups(groups
        .filter(group => group.id !== groupId)
        .map(group => group.id === DEFAULT_CHARACTER_WORLD_ID
            ? { ...group, memberIds: [...group.memberIds, ...target.memberIds], legacyUserRelationsMigrated: [...(group.legacyUserRelationsMigrated || []), ...(target.legacyUserRelationsMigrated || [])], updatedAt: now }
            : group
        ));
}

export function moveCharacterToWorld(characterId: string, groupId: string): void {
    const now = new Date().toISOString();
    saveCharacterWorldGroups(loadCharacterWorldGroups().map(group => {
        const nextMemberIds = group.memberIds.filter(id => id !== characterId);
        const receivesMember = group.id === groupId;
        const memberIds = receivesMember ? [...nextMemberIds, characterId] : nextMemberIds;
        const memberSet = new Set(memberIds);
        return {
            ...group,
            memberIds,
            relations: group.relations.filter(relation =>
                (memberSet.has(relation.fromCharacterId) || userIdentityFromNode(relation.fromCharacterId)) && (memberSet.has(relation.toCharacterId) || userIdentityFromNode(relation.toCharacterId))
            ),
            updatedAt: receivesMember || nextMemberIds.length !== group.memberIds.length ? now : group.updatedAt,
        };
    }));
}

export const characterPairKey = (a:string,b:string) => JSON.stringify([a,b].sort());
export function characterChatFriends(a:string,b:string):boolean {
    if(a===b || userIdentityFromNode(a) || userIdentityFromNode(b)) return false;
    const group=loadCharacterWorldGroups().find(g=>g.memberIds.includes(a)&&g.memberIds.includes(b));
    if(!group)return false;
    const key=characterPairKey(a,b), explicit=group.chatFriendPairs?.[key];
    if(explicit)return explicit.enabled;
    const relations=group.relations.filter(r=>characterPairKey(r.fromCharacterId,r.toCharacterId)===key);
    if(relations.some(r=>r.sourceMessageId))return true;
    try { const old=JSON.parse(kvGet("ai_phone_shared_communications_v1")||"[]") as {owner:string;peer:string;kind:string}[];
      return relations.length>0&&old.some(e=>e.kind==="chat"&&characterPairKey(e.owner,e.peer)===key);
    }catch{return false;}
}
export function setCharacterChatFriends(a:string,b:string,enabled:boolean,sourceMessageId?:string):void {
    if(a===b || userIdentityFromNode(a) || userIdentityFromNode(b))return;
    saveCharacterWorldGroups(loadCharacterWorldGroups().map(g=>g.memberIds.includes(a)&&g.memberIds.includes(b)?{...g,chatFriendPairs:{...g.chatFriendPairs,[characterPairKey(a,b)]:{enabled,...(enabled&&sourceMessageId?{sourceMessageId}:{})}}}:g));
}
export function addCharacterWorldRelation(groupId: string, fromCharacterId: string, toCharacterId: string, label: string, options?: { bidirectional?: boolean; locked?: boolean; kind?: RelationKind; chatFriends?: boolean; sourceMessageId?: string }): void {
    const trimmedLabel = label.trim();
    if (!trimmedLabel || fromCharacterId === toCharacterId) return;
    const now = new Date().toISOString();
    saveCharacterWorldGroups(loadCharacterWorldGroups().map(group => {
        if (group.id !== groupId) return group;
        const memberSet = new Set(group.memberIds);
        const users = new Set(loadUserIdentities().map(i => userRelationNode(i.id)));
        if (!(memberSet.has(fromCharacterId) || users.has(fromCharacterId)) || !(memberSet.has(toCharacterId) || users.has(toCharacterId)) || (users.has(fromCharacterId) && users.has(toCharacterId))) return group;
        return {
            ...group,
            ...(options?.chatFriends!==undefined && memberSet.has(fromCharacterId)&&memberSet.has(toCharacterId)?{chatFriendPairs:{...group.chatFriendPairs,[characterPairKey(fromCharacterId,toCharacterId)]:{enabled:options.chatFriends}}}:{}),
            relations: [
                ...group.relations,
                {
                    id: generateId("relation"),
                    fromCharacterId,
                    toCharacterId,
                    label: trimmedLabel,
                    bidirectional: options?.bidirectional === true,
                    locked: options?.kind === "family" || (options?.locked ?? options?.kind === "enemy"),
                    kind: normalizeRelationKind(options?.kind),
                    ...(options?.sourceMessageId ? { sourceMessageId: options.sourceMessageId } : {}),
                    createdAt: now,
                },
            ],
            updatedAt: now,
        };
    }));
}

export function updateCharacterWorldRelation(groupId: string, relationId: string, patch: Pick<CharacterWorldRelation, "label" | "bidirectional" | "locked" | "kind"> & {chatFriends?:boolean}): void {
    const label = patch.label.trim(); if (!label) return;
    const relation=loadCharacterWorldGroups().find(g=>g.id===groupId)?.relations.find(r=>r.id===relationId);
    if(relation&&patch.chatFriends!==undefined&&characterChatFriends(relation.fromCharacterId,relation.toCharacterId)!==patch.chatFriends)setCharacterChatFriends(relation.fromCharacterId,relation.toCharacterId,patch.chatFriends);
    saveCharacterWorldGroups(loadCharacterWorldGroups().map(group => group.id === groupId ? { ...group, relations: group.relations.map(relation => relation.id === relationId ? { ...relation, label, bidirectional: patch.bidirectional === true, locked: patch.kind === "family" || patch.locked === true, kind: normalizeRelationKind(patch.kind) } : relation), updatedAt: new Date().toISOString() } : group));
}

export function deleteCharacterWorldRelation(groupId: string, relationId: string): void {
    const now = new Date().toISOString();
    saveCharacterWorldGroups(loadCharacterWorldGroups().map(group =>
        group.id === groupId
            ? { ...group, relations: group.relations.filter(relation => relation.id !== relationId), updatedAt: now }
            : group
    ));
}

export function getCharacterWorldGroupId(characterId: string): string | null {
    return loadCharacterWorldGroups().find(group => group.memberIds.includes(characterId))?.id ?? null;
}

export function getCharacterWorldGroup(characterId: string): CharacterWorldGroup | null {
    return loadCharacterWorldGroups().find(group => group.memberIds.includes(characterId)) ?? null;
}

export function areCharactersInSameWorld(firstCharacterId: string, secondCharacterId: string, worlds?: WorldIndex): boolean {
    if (!firstCharacterId || !secondCharacterId) return false;
    if (firstCharacterId === secondCharacterId) return true;
    const firstGroupId = worlds ? worlds.get(firstCharacterId)?.id : getCharacterWorldGroupId(firstCharacterId);
    const secondGroupId = worlds ? worlds.get(secondCharacterId)?.id : getCharacterWorldGroupId(secondCharacterId);
    return Boolean(firstGroupId && secondGroupId && firstGroupId === secondGroupId);
}

/** Per projection only. Match the first membership, just like getCharacterWorldGroup. */
export function indexCharacterWorlds(): ReadonlyMap<string, CharacterWorldGroup> {
    const index = new Map<string, CharacterWorldGroup>();
    for (const group of loadCharacterWorldGroups()) {
        for (const id of group.memberIds) if (!index.has(id)) index.set(id, group);
    }
    return index;
}

type WorldIndex = ReadonlyMap<string, CharacterWorldGroup>;

export function canCharacterSeeMomentPost(post: MomentPost, viewerCharacterId: string, worlds?: WorldIndex): boolean {
    if (post.authorType === "user") return post.visibility.includes(viewerCharacterId);
    if (post.authorId === viewerCharacterId) return true;
    return post.visibility.includes(viewerCharacterId) && areCharactersInSameWorld(post.authorId, viewerCharacterId, worlds);
}

export function isMomentRealCharacterAllowedForViewer(viewerCharacterId: string, targetCharacterId: string): boolean {
    return areCharactersInSameWorld(viewerCharacterId, targetCharacterId);
}

export function isMomentRealCharacterAllowedForPost(post: MomentPost, targetCharacterId: string, anchorCharacterId?: string): boolean {
    if (post.authorType === "character") {
        return areCharactersInSameWorld(post.authorId, targetCharacterId);
    }
    if (anchorCharacterId) {
        return areCharactersInSameWorld(anchorCharacterId, targetCharacterId);
    }
    return post.visibility.includes(targetCharacterId);
}

export function isMomentCommentVisibleToCharacter(post: MomentPost, comment: MomentComment, viewerCharacterId: string, worlds?: WorldIndex): boolean {
    if (!canCharacterSeeMomentPost(post, viewerCharacterId, worlds)) return false;

    if (comment.replyToAuthorType === "character" && comment.replyToAuthorId) {
        return areCharactersInSameWorld(viewerCharacterId, comment.replyToAuthorId, worlds);
    }

    if (comment.authorType === "user") return true;

    if (comment.authorType === "character" && !areCharactersInSameWorld(viewerCharacterId, comment.authorId, worlds)) {
        return false;
    }

    if (comment.authorType === "npc" && post.authorType === "character" && !areCharactersInSameWorld(viewerCharacterId, post.authorId, worlds)) {
        return false;
    }

    return true;
}

export function getVisibleMomentCommentsForCharacter(post: MomentPost, viewerCharacterId: string, comments: MomentComment[], worlds?: WorldIndex): MomentComment[] {
    return comments.filter(comment => isMomentCommentVisibleToCharacter(post, comment, viewerCharacterId, worlds));
}

export function getVisibleMomentLikesForCharacter(post: MomentPost, viewerCharacterId: string, likes: MomentLike[], worlds?: WorldIndex): MomentLike[] {
    if (!canCharacterSeeMomentPost(post, viewerCharacterId, worlds)) return [];
    return likes.filter(like => {
        if (like.authorType === "user") return true;
        if (like.authorType === "character") return areCharactersInSameWorld(viewerCharacterId, like.authorId, worlds);
        if (post.authorType === "character") return areCharactersInSameWorld(viewerCharacterId, post.authorId, worlds);
        return true;
    });
}

export function formatCharacterRelationsForPrompt(characterId: string): string {
    const groups = loadCharacterWorldGroups();
    const group = groups.find(item => item.memberIds.includes(characterId)) ?? null;
    if (!group) return "";
    const worldDescription = group.description.trim();
    const hasWorldSetup = groups.length > 1 || group.id !== DEFAULT_CHARACTER_WORLD_ID || group.relations.length > 0 || Boolean(worldDescription);
    if (!hasWorldSetup) return "";

    const characters = loadCharacters();
    const nameById = new Map(characters.map(character => [character.id, character.name]));
    // 标注哪些同世界角色已是用户好友——供「推荐联系人」判断是否还需要发名片
    const contactIds = new Set(loadChatContacts().map(contact => contact.characterId));
    const memberNames = group.memberIds
        .map(memberId => {
            const name = nameById.get(memberId);
            if (!name) return null;
            return contactIds.has(memberId) ? `${name}（已是用户好友）` : name;
        })
        .filter((name): name is string => Boolean(name));

    const lines: string[] = [];
    lines.push(`当前世界观：${group.name}。`);
    lines.push("后台关系资料与人设仅供理解剧情、保持人物一致，不代表角色本人知道其中全部信息。以关系方向、描述及本人记忆判断实际认知，不得将未知信息当作已知。");
    lines.push("你当前的正式角色Chat好友："+characters.filter(c=>characterChatFriends(characterId,c.id)).map(c=>c.name).join("、")+"。未列出者不默认拥有私人联系方式。");
    if (worldDescription) {
        lines.push(`世界观描述：${worldDescription}`);
    }
    if (memberNames.length > 0 && (groups.length > 1 || group.id !== DEFAULT_CHARACTER_WORLD_ID || worldDescription)) {
        lines.push(`同世界角色：${memberNames.join("、")}。`);
    }

    for (const relation of group.relations) {
        const fromName = nameById.get(relation.fromCharacterId);
        const toName = nameById.get(relation.toCharacterId);
        if (!fromName || !toName) continue;
        lines.push(relation.bidirectional ? `${fromName}与${toName}互为${relation.label}（双方共用同一关系）。` : `${fromName}是${toName}的${relation.label}。`);
        lines.push(relationPolicyText(relation.kind, relation.locked === true));
    }

    // 一跳视角简介：与 viewer 拉过线的角色，附上各自的简量人设，
    // 让 viewer 生成时「知道对方是谁」，避免对方在其口中/笔下 OOC。
    // 没有简介的角色自然跳过（未生成时行为与旧版一致）。
    const characterById = new Map(characters.map(character => [character.id, character]));
    const counterpartIds = new Set<string>();
    for (const relation of group.relations) {
        if (relation.fromCharacterId === characterId) counterpartIds.add(relation.toCharacterId);
        else if (relation.toCharacterId === characterId) counterpartIds.add(relation.fromCharacterId);
    }
    const briefLines: string[] = [];
    for (const counterpartId of counterpartIds) {
        const counterpart = characterById.get(counterpartId);
        const brief = counterpart?.briefPersona?.trim();
        if (!counterpart || !brief) continue;
        briefLines.push(`- ${counterpart.name}：${brief}`);
    }
    if (briefLines.length > 0) {
        lines.push("与你有关系的角色简介（供你在提及、转述或与其互动时保持其人设一致）：");
        lines.push(...briefLines);
    }

    return lines.join("\n");
}

/** Relation boundaries involving the viewer, scoped to the actual user identity. */
export function formatFixedCharacterRelationsForPrompt(characterId: string, identityId?: string): string {
    const names = new Map(loadCharacters().map(c => [c.id, c.name]));
    for (const user of loadUserIdentities()) if (user.id === identityId) names.set(userRelationNode(user.id), user.name);
    return loadCharacterWorldGroups().flatMap(group => group.relations.filter(r => (r.fromCharacterId === characterId || r.toCharacterId === characterId) && (!userIdentityFromNode(r.fromCharacterId) || userIdentityFromNode(r.fromCharacterId) === identityId) && (!userIdentityFromNode(r.toCharacterId) || userIdentityFromNode(r.toCharacterId) === identityId)).map(r => {
        const from = names.get(r.fromCharacterId), to = names.get(r.toCharacterId);
        if (!from || !to) return "";
        return `${r.bidirectional ? `${from}与${to}互为${r.label}` : `${from}是${to}的${r.label}`}。${relationPolicyText(r.kind, r.locked === true)}`;
    })).filter(Boolean).join("\n");
}

/** Map placement only; never changes identity bindings or relationship records. */
export function placeWorldUserCard(groupId: string, identityId: string, position: { x: number; y: number }): void {
    if (!loadUserIdentities().some(identity => identity.id === identityId)) return;
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) return;
    saveCharacterWorldGroups(loadCharacterWorldGroups().map(group => group.id === groupId ? { ...group, userCards: { ...group.userCards, [identityId]: position } } : group));
}
