"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getChatImageFromIndexedDB } from "@/lib/chat-asset-storage";
import { resolveChatCharacterAvatar, resolveChatCharacterDisplayName, CHAT_CHARACTER_PROFILES_UPDATED_EVENT } from "@/lib/chat-profile-storage";
import { CHAT_APP_SETTINGS_UPDATED_EVENT, loadChatSessions, resolveChatUserAvatar } from "@/lib/chat-storage";
import { loadCharacters, CHARACTERS_UPDATED_EVENT } from "@/lib/character-storage";
import { resolveUserIdentity, USER_IDENTITIES_UPDATED_EVENT } from "@/lib/settings-storage";
import type { Character } from "@/lib/character-types";

const normalizeName = (name: string) => name.trim().normalize("NFKC").toLocaleLowerCase();
const AvatarDirectory = createContext<ReturnType<typeof useCheckPhoneAvatars> | null>(null);

export function useCheckPhoneAvatars(character: Character) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const events = [
      CHARACTERS_UPDATED_EVENT,
      CHAT_CHARACTER_PROFILES_UPDATED_EVENT,
      CHAT_APP_SETTINGS_UPDATED_EVENT,
      USER_IDENTITIES_UPDATED_EVENT,
      "chat-character-remark-updated",
      "settings-bindings-updated",
    ];
    const refresh = () => setRevision(value => value + 1);
    events.forEach(event => window.addEventListener(event, refresh));
    return () => events.forEach(event => window.removeEventListener(event, refresh));
  }, []);

  return useMemo(() => {
    const people = loadCharacters();
    const owner = people.find(person => person.id === character.id) ?? character;
    const session = loadChatSessions().find(item => !item.isGroup && item.contactId === character.id);
    const user = resolveUserIdentity(character.id, "checkphone");
    const userAvatar = resolveChatUserAvatar(session, user?.avatarUrl);
    const checkPhoneUserDisplayName = session?.characterRemarkForUser?.trim() || user?.name?.trim() || "用户";
    const userNames = new Set([checkPhoneUserDisplayName, user?.name ?? "", "用户"].map(normalizeName).filter(Boolean));
    const phoneOwnerAvatar = resolveChatCharacterAvatar(owner);
    function findAvatar(label: string, personId?: string) {
      if (personId === "user" || (user?.id && personId === user.id)) return userAvatar;
      if (personId === owner.id) return phoneOwnerAvatar;
      const byId = personId ? people.find(person => person.id === personId) : undefined;
      if (byId) return resolveChatCharacterAvatar(byId);
      const name = normalizeName(label);
      if (!name) return null;
      const matches = people.filter(person => normalizeName(person.name) === name || normalizeName(resolveChatCharacterDisplayName(person)) === name);
      if (matches.length === 1 && !userNames.has(name)) return resolveChatCharacterAvatar(matches[0]);
      if (matches.length === 0 && userNames.has(name)) return userAvatar;
      return null;
    }
    return { findAvatar, phoneOwnerAvatar, userAvatar, checkPhoneUserDisplayName };
  }, [character, revision]);
}

export function CheckPhoneAvatarProvider({ character, children }: { character: Character; children: ReactNode }) {
  const directory = useCheckPhoneAvatars(character);
  return <AvatarDirectory.Provider value={directory}>{children}</AvatarDirectory.Provider>;
}

export function CheckPhoneAvatarImage({ label, personId, source, fallbackSource, fallback, className }: {
  label: string;
  personId?: string;
  source?: string | null;
  fallbackSource?: string | null;
  fallback?: ReactNode;
  className?: string;
}) {
  const directory = useContext(AvatarDirectory);
  const resolved = source === undefined ? directory?.findAvatar(label, personId) || fallbackSource : source;
  const assetId = resolved?.startsWith("asset://") ? resolved.slice(8) : null;
  const [image, setImage] = useState<{ assetId: string; url: string } | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!assetId) return;
    let active = true;
    void getChatImageFromIndexedDB(assetId).then(url => {
      if (active && url) setImage({ assetId, url });
    }).catch(() => {});
    return () => { active = false; };
  }, [assetId]);

  const url = assetId ? (image?.assetId === assetId ? image.url : null) : resolved;
  return url && url !== failedUrl
    ? <img className={className ? `cp-checkphone-avatar-image ${className}` : "cp-checkphone-avatar-image"} src={url} alt="" onError={() => setFailedUrl(url)} />
    : <>{fallback ?? Array.from(label.trim())[0] ?? "?"}</>;
}
