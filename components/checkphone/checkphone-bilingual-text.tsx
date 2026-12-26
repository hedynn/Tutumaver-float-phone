"use client";

import { useEffect, useState, type KeyboardEvent, type MouseEvent } from "react";
import { normalizeBilingualTextInput } from "@/lib/bilingual-text";
import { splitCheckPhoneBilingualDisplay } from "@/lib/checkphone-bilingual-display";
import {
  CHECKPHONE_SETTINGS_CHANGED_EVENT,
  loadCheckPhoneSettings,
  type CheckPhoneSettings,
} from "@/lib/checkphone-settings";

export type CheckPhoneBilingualTone =
  | "default"
  | "light"
  | "ios"
  | "chat"
  | "messages"
  | "browser"
  | "photos"
  | "notes"
  | "shopping"
  | "assets"
  | "phone"
  | "telegram"
  | "x"
  | "reddit"
  | "youtube"
  | "bilibili"
  | "instagram"
  | "douyin"
  | "weibo"
  | "xiaohongshu"
  | "douban"
  | "steam"
  | "reading"
  | "music"
  | "email"
  | "takeout";

type CheckPhoneBilingualTextProps = {
  text: string;
  translated?: string;
  className?: string;
  tone?: CheckPhoneBilingualTone;
  variant?: "block" | "inline";
  collapseBilingualTranslation?: boolean;
};

export function normalizeCheckPhoneText(value: string): string {
  return normalizeBilingualTextInput(value);
}

export function CheckPhoneBilingualText({
  text,
  translated,
  className = "",
  tone = "default",
  variant = "block",
  collapseBilingualTranslation: collapseBilingualTranslationOverride,
}: CheckPhoneBilingualTextProps) {
  const normalized = normalizeCheckPhoneText(text);
  const bilingual = translated?.trim() && translated.trim() !== normalized
    ? { original: normalized, translated: translated.trim() }
    : splitCheckPhoneBilingualDisplay(normalized);
  const translationLabel = bilingual && "translationLabel" in bilingual ? bilingual.translationLabel ?? "中文" : "中文";
  const [settingsCollapseBilingualTranslation, setSettingsCollapseBilingualTranslation] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const collapseBilingualTranslation = collapseBilingualTranslationOverride ?? settingsCollapseBilingualTranslation;

  useEffect(() => {
    if (collapseBilingualTranslationOverride !== undefined) return;
    const sync = (settings: CheckPhoneSettings) => {
      setSettingsCollapseBilingualTranslation(settings.collapseBilingualTranslation);
    };
    sync(loadCheckPhoneSettings());

    const handleSettingsChange = (event: Event) => {
      sync((event as CustomEvent<CheckPhoneSettings>).detail);
    };

    window.addEventListener(CHECKPHONE_SETTINGS_CHANGED_EVENT, handleSettingsChange);
    return () => window.removeEventListener(CHECKPHONE_SETTINGS_CHANGED_EVENT, handleSettingsChange);
  }, [collapseBilingualTranslationOverride]);

  useEffect(() => {
    setExpanded(!collapseBilingualTranslation);
  }, [normalized, translated, collapseBilingualTranslation]);

  if (!bilingual) {
    return <span className={className}>{normalized}</span>;
  }

  function toggle(event: MouseEvent<HTMLSpanElement> | KeyboardEvent<HTMLSpanElement>) {
    event.stopPropagation();
    setExpanded((current) => !current);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLSpanElement>) {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    toggle(event);
  }

  return (
    <span className={`cp-bilingual cp-bilingual--${tone} cp-bilingual--${variant} ${className}`.trim()}>
      <span className="cp-bilingual-original">{bilingual.original}</span>
      <span
        className="cp-bilingual-toggle"
        role="button"
        tabIndex={0}
        onClick={toggle}
        onKeyDown={handleKeyDown}
        aria-expanded={expanded}
      >
        {expanded ? "收起" + translationLabel : translationLabel}
      </span>
      {expanded && variant === "inline" ? (
        <>
          <span className="cp-bilingual-inline-separator" aria-hidden="true"> </span>
          <span className="cp-bilingual-translation">{bilingual.translated}</span>
        </>
      ) : null}
      {expanded && variant === "block" ? (
        <>
          <span className="cp-bilingual-divider" aria-hidden="true" />
          <span className="cp-bilingual-translation">{bilingual.translated}</span>
        </>
      ) : null}
    </span>
  );
}
