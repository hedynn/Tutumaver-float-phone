"use client";

import { useEffect, useMemo } from "react";
import { extractCssImports, scopeSessionCSS } from "@/lib/css-scoper";

/**
 * 会话自定义 CSS 注入器。
 *
 * 把用户 CSS 里的 @import（多为 Google Fonts）抽成独立的 <link rel="stylesheet">，
 * 其余规则加作用域后走内联 <style>。@import 若留在 <style> 里，iOS WebKit 在其
 * 加载/重试期间会挂起整张样式表，网络不通时页面会在有 CSS/无 CSS 之间反复闪烁
 * （剧情模式拉到顶/底时最明显）。
 *
 * <link> 带 precedence 属性由 React 19 提升进 <head> 并按 href 去重，跨重渲染
 * 保持稳定；字体加载失败只缺字体，不影响其余自定义样式。
 */
export function SessionCustomCSS({ css, scope, transientImports = false, importsEnabled = true }: {
    css: string;
    scope: string;
    /** Selected chat styles must release their remote imports when replaced. */
    transientImports?: boolean;
    /** Hidden, kept-alive chat rooms may keep inline CSS, not global stylesheet links. */
    importsEnabled?: boolean;
}) {
    const { imports, body } = useMemo(() => {
        const extracted = extractCssImports(css || "");
        return { imports: extracted.imports, body: extracted.css };
    }, [css]);
    const scoped = useMemo(() => scopeSessionCSS(body, scope), [body, scope]);

    return (
        <>
            {importsEnabled && imports.map((href) => (
                scope.startsWith(".story-session-") ? <StoryStylesheet key={href} href={href} /> :
                transientImports ? <link key={href} rel="stylesheet" href={href} /> :
                <link key={href} rel="stylesheet" href={href} precedence="default" />
            ))}
            {scoped ? <style dangerouslySetInnerHTML={{ __html: scoped }} /> : null}
        </>
    );
}

// Keep the local story UI available while remote font/icon styles load.
function StoryStylesheet({ href }: { href: string }) {
    useEffect(() => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = href;
        let timer: number | undefined;
        link.onerror = () => {
            link.onerror = null;
            link.remove();
            timer = window.setTimeout(() => document.head.appendChild(link), 1500);
        };
        document.head.appendChild(link);
        return () => {
            window.clearTimeout(timer);
            link.onerror = null;
            link.remove();
        };
    }, [href]);
    return null;
}
