"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Volume2, Loader2 } from "lucide-react";
import { parseOfflineDialogue } from "@/lib/offline-dialogue";
import { normalizeBilingualTextInput } from "@/lib/bilingual-text";
import { normalizeProseParagraphDisplay } from "@/lib/prose-paragraph-display";
import { resolveUserVoiceConfig, resolveVoiceConfig, synthesizeSpeech, playAudioBlobViaMediaElement } from "@/lib/tts-service";
import { BilingualTextBlock, isStandaloneHtmlPreviewContent } from "./message-bubble";

let stopCurrentOfflineSpeech: (() => void) | null = null;

function Speech({ original, translated, role, characterId, defaultExpanded = false }: { defaultExpanded?: boolean; original: string; translated: string; role: "user" | "assistant"; characterId: string }) {
    const [expanded, setExpanded] = useState(defaultExpanded);
    const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
    const [error, setError] = useState("");
    const audio = useRef<{ abort: () => void } | null>(null);
    const token = useRef(0);
    const cache = useRef<{ key: string; blob: Blob } | null>(null);
    const stop = useRef<(() => void) | null>(null);
    useEffect(() => () => { token.current++; audio.current?.abort(); if (stopCurrentOfflineSpeech === stop.current) stopCurrentOfflineSpeech = null; }, [original, role, characterId]);
    async function play() {
        if (state !== "idle") { token.current++; audio.current?.abort(); setState("idle"); return; }
        const config = role === "user" ? resolveUserVoiceConfig() : resolveVoiceConfig(characterId, "chat");
        if (!config) { setError(role === "user" ? "请先在全局聊天信息中绑定用户音色" : "请先给角色绑定语音配置"); return; }
        stopCurrentOfflineSpeech?.();
        const cancel = () => { token.current++; audio.current?.abort(); audio.current = null; setState("idle"); };
        stop.current = cancel; stopCurrentOfflineSpeech = cancel;
        const current = ++token.current;
        const key = JSON.stringify(config) + original;
        setError(""); setState("loading");
        try {
            const blob = cache.current?.key === key ? cache.current.blob : await synthesizeSpeech(original, config);
            if (current !== token.current) return;
            if (!blob) throw new Error("没有生成音频，请重试");
            cache.current = { key, blob };
            let started = false;
            const player = playAudioBlobViaMediaElement(blob, () => { started = true; if (current === token.current) setState("playing"); });
            audio.current = player;
            await player.promise;
            if (current === token.current && !started) throw new Error("播放未开始，请再次点击播放");
        } catch (e) { if (current === token.current) setError(e instanceof Error ? e.message : "播放失败"); }
        finally { if (current === token.current) { setState("idle"); audio.current = null; if (stopCurrentOfflineSpeech === cancel) stopCurrentOfflineSpeech = null; } }
    }
    return <span className="offline-speech">
        <span className="offline-speech-line">
            <button type="button" className="offline-speech-play" data-playback={state} aria-pressed={state === "playing"} aria-label={state === "idle" ? "播放原文对白" : "停止播放"} onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); void play(); }}>{state === "loading" ? <Loader2 size={15} className="animate-spin" /> : <Volume2 size={16} className={state === "playing" ? "offline-speech-playing" : undefined} />}</button>
            <button type="button" className="offline-speech-original" aria-expanded={translated ? expanded : undefined} aria-label={translated ? "展开或收起翻译" : "原文对白"} onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); if (translated) setExpanded(!expanded); }}>{original}</button>
        </span>
        {translated && expanded ? <button type="button" className="offline-speech-translation" aria-label="收起翻译" onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setExpanded(false); }}>{translated}</button> : null}
        {error ? <span role="alert" className="chat-offline-scenes-error">{error}</span> : null}
    </span>;
}
// Retain the old compact behavior for opaque HTML/code. Only plain prose
// gets the display-only paragraph treatment; speech retains its own layout.
const opaqueMarkup = /(?:<\/?[a-z][^>\n]*(?:>|$)|^[ \t]*(?:```|~~~))/im;
const legacyCompact = (text: string) => text.replace(/\r?\n(?:[^\S\r\n]*\r?\n){2,}/g, "\n\n");

export function compactOfflineParagraphs(text: string): string {
    return opaqueMarkup.test(text) ? legacyCompact(text) : normalizeProseParagraphDisplay(text);
}

// Preview is still the lightweight text path. Apply the same plain prose
// normalization without modifying raw speech spans (including unfinished
// streamed spans) or introducing blank lines in HTML and code.
export function formatOfflineStreamParagraphDisplay(text: string): string {
    const pieces = text.split(/(<speech\b[^>]*>[\s\S]*?(?:<\/speech\s*>|$))/gi);
    if (pieces.some((piece,index) => index % 2 === 0 && opaqueMarkup.test(piece))) return legacyCompact(text);
    if (pieces.length === 1) return compactOfflineParagraphs(normalizeBilingualTextInput(text));
    return pieces.map((piece,index) => {
        if (index % 2) return piece;
        const prose = normalizeBilingualTextInput(piece);
        // Preserve the existing boundary whitespace around speech, but
        // normalize the plain interior in the same way as the saved prose.
        return legacyCompact(prose.replace(/\S[\s\S]*\S|\S/, body => compactOfflineParagraphs(body)));
    }).join("");
}

export function OfflineDialogueText({ text, role, characterId, speakers, defaultExpanded = false }: { text: string; role: "user" | "assistant"; characterId: string; speakers?: Record<string,string>; defaultExpanded?: boolean }) {
    const parts = useMemo(() => parseOfflineDialogue(text), [text]);
    if (!parts.some(part => part.kind === "dialogue") && isStandaloneHtmlPreviewContent(text)) return <BilingualTextBlock text={text} mode="markdown" defaultExpanded={defaultExpanded} htmlFrameVariant="offline" />;
    return <div className="offline-prose">{parts.map((part, index) => {
        if (part.kind === "dialogue") {
            const id = role === 'user' ? (part.speaker === 'user' ? characterId : undefined) : speakers?.[part.speaker];
            return id !== undefined ? <Speech key={`${index}:${part.original}`} {...part} defaultExpanded={defaultExpanded} role={role} characterId={id} /> : <span key={index} className="offline-narration">{part.original}{part.translated ? ` | ${part.translated}` : ''}</span>;
        }
        // Blocks supply their own paragraph spacing. Source newlines at the
        // speech boundary must not become additional empty rendered lines.
        const narration = part.text.replace(/^(?:[ \t]*\r?\n)+|(?:\r?\n[ \t]*)+$/g, "");
        return narration.trim() ? <span key={index} className="offline-narration">{role === "assistant" ? compactOfflineParagraphs(narration) : narration}</span> : null;
    })}</div>;
}
