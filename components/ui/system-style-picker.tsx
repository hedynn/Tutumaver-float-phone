"use client";

import { useContext } from "react";
import { Blend, ChevronDown } from "lucide-react";
import { SystemStyleContext } from "@/lib/system-style";

export function SystemStylePicker({ rowStyles }: { rowStyles?: Readonly<Record<string, string>> }) {
  const {identity, style, personal, change} = useContext(SystemStyleContext);
  return (
    <section className={rowStyles?.row ?? "system-style-picker"} aria-label="界面风格">
      <span className={rowStyles?.rowIcon ?? "system-style-symbol"}><Blend size={rowStyles ? 19 : 21} strokeWidth={rowStyles ? 1.65 : 1.8} aria-hidden/></span>
      <div className={rowStyles?.rowLabel ?? "system-style-title"}>界面风格
        {identity ? (
          <label className="system-style-owner">
            <span>{personal ? (identity.name || "当前身份") + " 专用" : "全局共享"}</span>
            <ChevronDown size={12}/>
            <select aria-label="界面风格适用范围" value={personal ? "personal" : "global"}
              onChange={event => change(style, event.target.value === "personal")}>
              <option value="global">{personal ? "恢复跟随全局" : "全局共享"}</option>
              <option value="personal">仅为{identity.name || "当前身份"}设置</option>
            </select>
          </label>
        ) : <span className="system-style-owner">全局共享</span>}
      </div>
      <div className="system-style-options" role="group" aria-label="界面风格">
        {(["default","ios"] as const).map(id =>
          <button type="button" key={id} aria-pressed={style === id} onClick={() => change(id, personal)}>
            {id === "ios" ? "iOS" : "默认"}
          </button>
        )}
      </div>
    </section>
  );
}
