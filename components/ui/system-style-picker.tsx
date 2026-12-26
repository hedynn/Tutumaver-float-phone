"use client";

import { useContext } from "react";
import { Blend, ChevronDown } from "lucide-react";
import { SystemStyleContext } from "@/lib/system-style";

export function SystemStylePicker() {
  const {identity, style, personal, change} = useContext(SystemStyleContext);
  return (
    <section className="system-style-picker" aria-label="界面风格">
      <span className="system-style-symbol"><Blend size={21} strokeWidth={1.8}/></span>
      <div className="system-style-title">界面风格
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
