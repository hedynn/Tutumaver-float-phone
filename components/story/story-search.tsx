"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeftIcon, MagnifyingGlassIcon } from "@heroicons/react/24/solid";
import { storyBody } from "@/lib/story-fold-tags";
import { isStoryGenerationError, loadStoryMessages, type StorySession } from "@/lib/story-storage";

export type StorySearchTarget = { sessionId: string; messageId: string; keyword: string; occurrence: number };

function literal(keyword: string) {
  return new RegExp(keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
}

// Match across inline markup without replacing React-managed text nodes.
export function findStoryRange(row: HTMLElement, hit: StorySearchTarget) {
  const walker = document.createTreeWalker(row.querySelector(".story-richtext") || row, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let text = "";
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.parentElement?.closest("details,button,style,script")) continue;
    nodes.push(node);
    text += node.data;
  }
  const pattern = literal(hit.keyword);
  let match = pattern.exec(text);
  for (let i = 0; match && i < hit.occurrence; i++) match = pattern.exec(text);
  if (!match) return null;
  const range = document.createRange();
  const end = match.index + match[0].length;
  let offset = 0;
  for (const node of nodes) {
    const next = offset + node.length;
    if (offset <= match.index && match.index < next) range.setStart(node, match.index - offset);
    if (end <= next) {
      range.setEnd(node, end - offset);
      return range;
    }
    offset = next;
  }
  return null;
}

const PAGE = 40;

export function StorySearch({ sessions, activeId, summaryTag, onBack, onSelect }: {
  sessions: StorySession[];
  activeId: string;
  summaryTag?: string;
  onBack: () => void;
  onSelect: (hit: StorySearchTarget) => void;
}) {
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [all, setAll] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const id = window.setTimeout(() => setKeyword(input.trim()), 180);
    return () => window.clearTimeout(id);
  }, [input]);

  const ready = !!keyword && keyword === input.trim();
  const entries = useMemo(() => sessions.filter(session => all || session.id === activeId)
    .flatMap(session => loadStoryMessages(session.id).filter(message => !isStoryGenerationError(message))
      .map(message => ({ message, branch: session.branchName || "主线剧情" })))
    .sort((a, b) => (b.message.createdAt || "").localeCompare(a.message.createdAt || "")),
  [sessions, activeId, all]);

  const results = useMemo(() => {
    const hits: (StorySearchTarget & { label: string; before: string; matched: string; after: string })[] = [];
    if (!ready) return hits;
    const pattern = literal(keyword);
    for (const { message, branch } of entries) {
      const body = storyBody(message.renderedContent || message.rawContent || "", summaryTag);
      let occurrence = 0;
      for (const match of body.matchAll(pattern)) {
        const start = match.index!;
        const end = start + match[0].length;
        const role = message.role === "user" ? "我" : message.role === "assistant" ? "角色" : "旁白";
        const date = new Date(message.createdAt);
        const time = Number.isNaN(date.getTime()) ? "" : date.toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" });
        hits.push({
          sessionId: message.sessionId, messageId: message.id, keyword, occurrence: occurrence++,
          label: [branch, role, time].filter(Boolean).join(" · "),
          before: (start > 24 ? "…" : "") + body.slice(Math.max(0, start - 24), start),
          matched: match[0], after: body.slice(end, end + 36) + (body.length > end + 36 ? "…" : ""),
        });
        if (hits.length > limit) return hits;
      }
    }
    return hits;
  }, [entries, ready, keyword, limit, summaryTag]);

  function resetList() {
    setLimit(PAGE);
    if (list.current) list.current.scrollTop = 0;
  }

  return (
    <div className="story-catalog-overlay story-search" role="dialog" aria-modal="true" aria-label="搜索剧情记录">
      <header className="story-settings-header">
        <button type="button" onClick={onBack} aria-label="返回剧情设置"><ChevronLeftIcon width={19} /></button>
        <strong>搜索剧情记录</strong>
      </header>
      <label className="story-search-field">
        <MagnifyingGlassIcon width={17} />
        <input autoFocus type="search" aria-label="搜索剧情记录" placeholder="搜索对话和正文" value={input}
          onChange={event => { setInput(event.target.value); resetList(); }}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur();
          }} />
      </label>
      {sessions.length > 1 && <div className="story-search-scope">
        {["当前剧情", "主线及全部分线"].map((label, index) => (
          <button type="button" key={label} aria-pressed={all === Boolean(index)}
            onClick={() => { setAll(Boolean(index)); resetList(); }}>{label}</button>
        ))}
      </div>}
      <div className="story-settings-scroll" ref={list}>
        <p className="story-settings-empty" role="status">
          {!input.trim() ? "输入关键词，点搜索结果回到原文" : !ready ? "搜索中…" :
            !results.length ? "没有找到相关剧情" : results.length > limit ? "已显示前 " + limit + " 处匹配" : "找到 " + results.length + " 处匹配"}
        </p>
        {results.slice(0, limit).map(hit => (
          <button type="button" className="story-search-hit" key={hit.sessionId + ":" + hit.messageId + ":" + hit.occurrence}
            onClick={() => onSelect(hit)}>
            <small>{hit.label}</small>
            {hit.before}<strong>{hit.matched}</strong>{hit.after}
          </button>
        ))}
        {results.length > limit && <button type="button" className="story-search-hit" onClick={() => setLimit(limit + PAGE)}>显示更多</button>}
      </div>
    </div>
  );
}
