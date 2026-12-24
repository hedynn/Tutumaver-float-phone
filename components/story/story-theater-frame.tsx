"use client";

import { useMemo } from "react";
import { CustomStatusFrame } from "@/components/chat/custom-status-frame";
import { bindTheaterTextSlots, theaterTextSlots } from "@/lib/story-theater-fields";
import { prepareStoryTheaterDisplayHtml } from "@/lib/story-theater-default-render";

export function StoryTheaterFrame({ html, raw, preview = false }: { html: string; raw: string; preview?: boolean }) {
  const slots = useMemo(() => theaterTextSlots(html), [html]);
  const bound = useMemo(() => bindTheaterTextSlots(html, slots, raw), [html, slots, raw]);
  const displayHtml = useMemo(() => prepareStoryTheaterDisplayHtml(bound.html), [bound.html]);
  return <>
    {slots.length > 0 && !bound.matched && (
      preview ? <p className="story-theater-data-note">预览需要示例数据。请按每行一个字段填写，例如：<code>{slots[0].key}=示例内容</code>。</p>
        : <details className="story-theater-data-note"><summary>没有找到模板需要的字段，查看小剧场原文</summary><div>{raw}</div></details>
    )}
    <CustomStatusFrame kind="theater" title={preview ? "小剧场预览" : "剧情小剧场"} html={displayHtml} raw={raw} />
  </>;
}
