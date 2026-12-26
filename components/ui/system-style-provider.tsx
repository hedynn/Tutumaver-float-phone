"use client";

import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { hydrateKvDb, kvGet, kvSet } from "@/lib/kv-db";
import { peekGlobalIdentity, USER_IDENTITIES_UPDATED_EVENT } from "@/lib/settings-storage";
import { SystemStyleContext, type SystemStyle } from "@/lib/system-style";

const key = "ai_phone_system_style_v1";
type Preferences = { global: SystemStyle; overrides: Record<string, SystemStyle> };

function read(): Preferences {
  try {
    const prefs = JSON.parse(kvGet(key) || "null");
    if (prefs && (prefs.global === "default" || prefs.global === "ios")) {
      return { global: prefs.global, overrides: prefs.overrides ?? {} };
    }
  } catch { /* Keep unrelated settings usable after a bad import. */ }
  return { global: "default", overrides: {} };
}

function snapshot() {
  const identity = peekGlobalIdentity();
  const {global, overrides} = read();
  const own = identity && overrides[identity.id];
  const personal = own === "default" || own === "ios";
  return {
    identity: identity && {id: identity.id, name: identity.name},
    style: personal ? own : global, personal,
  };
}

export function SystemStyleProvider({children}: {children: ReactNode}) {
  const [value, setValue] = useState(snapshot);
  useEffect(() => {
    let active = true;
    // Binding migrations can emit an update while the preferences page is rendering.
    const refresh = () => queueMicrotask(() => { if (active) setValue(snapshot()); });
    void hydrateKvDb().then(refresh);
    window.addEventListener(USER_IDENTITIES_UPDATED_EVENT, refresh);
    window.addEventListener("settings-bindings-updated", refresh);
    return () => {
      active = false;
      window.removeEventListener(USER_IDENTITIES_UPDATED_EVENT, refresh);
      window.removeEventListener("settings-bindings-updated", refresh);
    };
  }, []);
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (value.style === "ios") root.dataset.systemStyle = "ios";
    return () => { delete root.dataset.systemStyle; };
  }, [value.style]);

  const change = (style: SystemStyle, personal: boolean) => {
    const next = read();
    const id = value.identity?.id;
    if (personal && id) next.overrides[id] = style;
    else if (value.personal && id) delete next.overrides[id];
    else next.global = style;
    kvSet(key, JSON.stringify(next));
    setValue(snapshot());
  };

  return <SystemStyleContext.Provider value={{...value, change}}>{children}</SystemStyleContext.Provider>;
}
