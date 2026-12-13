"use client";
import { Smile, Frown, Angry, SmilePlus, Meh, Dice5, TrendingUp, type LucideIcon } from "lucide-react";
import { AdventureVoice } from "./adventure-voice";
import { useRef, useEffect } from "react";
import type { StreamMessage } from "@/lib/map-types";
import { BilingualTextBlock } from "@/components/chat/message-bubble";

const emotionIcons: Record<string, LucideIcon> = {
  happy: Smile, sad: Frown, angry: Angry, shy: SmilePlus, worried: Meh,
};

export const ADVENTURE_THEMES = [
  { name: "暗夜古卷", preview: "#e8d0a0" },
  { name: "粉彩甜心", preview: "#f8a0c8" },
  { name: "旧纸书卷", preview: "#8b6914" },
  { name: "青苹果园", preview: "#6aaa30" },
  { name: "清水蓝天", preview: "#3a9cc8" },
  { name: "暖阳卡通", preview: "#ff8820" },
  { name: "白昼山海", preview: "#176d68" },
];

type Props = {
  messages: StreamMessage[];
  avatarMap?: Record<string, string>;
  voiceCharacterMap?: Record<string,string>;
  fontFamily?: string;
  fontScale?: number;        // multiplier, default 1
  lineHeightScale?: number;  // multiplier, default 1
  bilingualTranslationEnabled?: boolean;
  defaultTranslationExpanded?: boolean;
  loading?: boolean;
  loadingText?: string;
  transparent?: boolean;     // when true, scroll container bg is transparent (for background images)
};

export default function MapTextStream({
  messages,
  avatarMap,
  voiceCharacterMap,
  fontFamily,
  fontScale = 1,
  lineHeightScale = 1,
  bilingualTranslationEnabled = false,
  defaultTranslationExpanded = false,
  loading,
  loadingText,
  transparent,
}: Props) {
  const baseFontSize = 14 * fontScale;
  const baseLineHeight = 1.8 * lineHeightScale;
  const scrollRef = useRef<HTMLDivElement>(null);
  const prevCount = useRef(0);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    if (messages.length > prevCount.current || prevCount.current === 0 || loading) {
      requestAnimationFrame(() => { node.scrollTop = node.scrollHeight; });
      const t = setTimeout(() => { node.scrollTop = node.scrollHeight; }, 500);
      prevCount.current = messages.length;
      return () => clearTimeout(t);
    }
  }, [messages.length, loading]);

  return (
    <div ref={scrollRef} style={{
      flex: 1, overflowY: "auto", padding: "12px 36px 12px 16px",
      display: "flex", flexDirection: "column", gap: 10,
      fontFamily: fontFamily || "var(--c-adv-font)" || "inherit",
      background: transparent ? "transparent" : "var(--c-adv-stream-bg)",
    }}>
      {messages.map(msg => (
        <MessageItem
          key={msg.id}
          msg={msg}
          avatarMap={avatarMap}
          voiceCharacterMap={voiceCharacterMap}
          fontSize={baseFontSize}
          lineHeight={baseLineHeight}
          bilingualTranslationEnabled={bilingualTranslationEnabled}
          defaultTranslationExpanded={defaultTranslationExpanded}
        />
      ))}

      {loading && (
        <div style={{ textAlign: "center", padding: "12px 0" }}>
          <style>{`
            @keyframes quill-write {
              0%, 100% { opacity: 0.3; transform: translateY(0); }
              50% { opacity: 1; transform: translateY(-2px); }
            }
          `}</style>
          <div style={{ display: "flex", justifyContent: "center", gap: 6, marginBottom: 6 }}>
            {["•", "•", "•"].map((c, i) => (
              <span key={i} style={{
                fontSize: "calc(14px*var(--app-text-scale,1))",
                animation: `quill-write 1.2s ease-in-out ${i * 0.3}s infinite`,
              }}>{c}</span>
            ))}
          </div>
          <div style={{
            fontSize: "calc(11px*var(--app-text-scale,1))", color: "var(--c-adv-accent-dim)",
            fontFamily: "inherit", letterSpacing: "0.15em",
          }}>
            {loadingText || "DM 正在书写命运..."}
          </div>
        </div>
      )}
    </div>
  );
}

function SpeakerAvatar({ src, fallback, size = 20 }: { src?: string; fallback?: string; size?: number }) {
  return (
    <div style={{
      width: size, height: size, borderRadius: "50%", flexShrink: 0,
      backgroundImage: src ? `url(${src})` : "none",
      backgroundColor: src ? "transparent" : "var(--c-adv-choice-bg)",
      backgroundSize: "cover", backgroundPosition: "center", backgroundRepeat: "no-repeat",
      border: "1px solid var(--c-adv-input-border)",
      display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: size * 0.5, color: "var(--c-adv-text-muted)",
    }}>
      {!src && (fallback || "?")}
    </div>
  );
}

function QuoteMark() {
  return (
    <svg aria-hidden="true" className="adv-quote" viewBox="0 0 24 18" fill="currentColor">
      <path d="M10 0C4 2 1 6 1 12a5 5 0 1 0 5-5c.4-2 2-4 5-5zM22 0c-6 2-9 6-9 12a5 5 0 1 0 5-5c.4-2 2-4 5-5z" />
    </svg>
  );
}

function MessageItem({
  msg,
  avatarMap,
  voiceCharacterMap,
  fontSize,
  lineHeight,
  bilingualTranslationEnabled,
  defaultTranslationExpanded,
}: {
  msg: StreamMessage;
  avatarMap?: Record<string, string>;
  voiceCharacterMap?: Record<string,string>;
  fontSize: number;
  lineHeight: number;
  bilingualTranslationEnabled: boolean;
  defaultTranslationExpanded: boolean;
}) {
  const avatar = msg.speaker ? avatarMap?.[msg.speaker] : undefined;

  switch (msg.type) {
    case "narration":
      return (
        <div style={{
          textAlign: "left", padding: "6px 4px",
          fontSize, lineHeight,
          color: "var(--c-adv-narration)", whiteSpace: "pre-wrap",
        }}>
          {msg.text}
        </div>
      );

    case "npc":
    case "player":
    case "character": {
      const speaker = msg.speaker || (msg.type === "player" ? "你" : "角色");
      const voiceId = msg.type === "character" && voiceCharacterMap?.[speaker];
      const Emotion = msg.type === "character" && emotionIcons[msg.emotion || ""];
      const text = msg.text.trim().replace(/^“([^“”]*)”$/u, "$1");
      return (
        <div className="adv-dialogue">
          <div className="adv-speaker">
            <SpeakerAvatar src={avatar} fallback={speaker[0]} size={19} />
            <strong>{speaker}</strong>
            {Emotion && <Emotion size={13} aria-label={msg.emotion} />}
            {voiceId && <AdventureVoice characterId={voiceId} text={msg.text} />}
          </div>
          <blockquote style={{ fontSize, lineHeight }}>
            <QuoteMark />
            {msg.type === "character" && bilingualTranslationEnabled
              ? <BilingualTextBlock text={text} mode="plain" defaultExpanded={defaultTranslationExpanded} />
              : <>{text}<span className="adv-quote-end"><QuoteMark /></span></>}
            {msg.type === "character" && bilingualTranslationEnabled && <QuoteMark />}
          </blockquote>
        </div>
      );
    }

    case "system": {
      // Older saves stored the icon in the text itself.
      const Icon = msg.symbol === "roll" || msg.text.startsWith("\u{1F3B2}") ? Dice5
        : msg.symbol === "growth" || msg.text.startsWith("\u{1F4C8}") ? TrendingUp : null;
      return (
        <div style={{
          textAlign: "center", padding: "2px 0",
          fontSize: "calc(11px*var(--app-text-scale,1))", color: "var(--c-adv-system)",
          fontFamily: "monospace", letterSpacing: "0.1em",
          overflowWrap: "break-word", wordBreak: "break-all",
        }}>
          {Icon && <Icon size={13} />} {msg.text.replace(/^[\u{1F3B2}\u{1F4C8}]\s*/u, "")}
        </div>
      );
    }

    case "location":
      return (
        <div style={{
          textAlign: "center", padding: "10px 0",
          borderTop: "1px solid var(--c-adv-input-border)",
          borderBottom: "1px solid var(--c-adv-input-border)",
          margin: "4px 0",
        }}>
          <span style={{
            fontSize: "calc(12px*var(--app-text-scale,1))", color: "var(--c-adv-location)", letterSpacing: "0.1em",
          }}>
            {msg.text}
          </span>
        </div>
      );

    case "roll":
      return (
        <div style={{ textAlign: "center", padding: "8px 0" }}>
          <div style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "var(--c-adv-text-muted)", marginBottom: 4 }}>
            {msg.speaker}
          </div>
          <div style={{
            fontSize: "calc(17px*var(--app-text-scale,1))", fontWeight: 600, letterSpacing: "0.04em",
            color: msg.emotion === "success" ? "var(--c-adv-accent)" : "var(--c-adv-text-dim)",
          }}>
            {msg.text}
          </div>
        </div>
      );

    default:
      return null;
  }
}
