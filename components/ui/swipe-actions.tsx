"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// ── 微信式左滑操作 ──
// 横向快滑露出操作按钮；竖向滚动、长按拖动等手势不受影响。
// 一个列表共享一个 controller，保证同时只有一行处于展开状态。

const DEFAULT_ACTIONS_WIDTH = 248; // 四个 62px 按钮

interface SwipeGesture {
    id: string;
    pointerId: number;
    startX: number;
    startY: number;
    base: number;
    locked: boolean;
    offset: number;
    direction: "left" | "right" | null;
    left: boolean;
    right: boolean;
    onSwipeRight: (() => void) | null;
}

export function useSwipeActions(width = DEFAULT_ACTIONS_WIDTH, { dismissible = false } = {}) {
    const [swipingId, setSwipingId] = useState<string | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);
    const gestureRef = useRef<SwipeGesture | null>(null);
    const suppressClickRef = useRef(false);

    const openRow = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!dismissible || !openId) return;
        const dismiss = (event: PointerEvent) => {
            if (!openRow.current?.contains(event.target as Node)) setOpenId(null);
        };
        document.addEventListener("pointerdown", dismiss, true);
        return () => document.removeEventListener("pointerdown", dismiss, true);
    }, [dismissible, openId]);

    const close = () => {
        setOpenId(null);
        setSwipingId(null);
    };

    const getContent = (wrapper: HTMLElement) =>
        wrapper.querySelector(":scope > .ui-swipe-content") as HTMLElement | null;

    const onPointerDown = (e: React.PointerEvent<HTMLDivElement>, id: string, opts?: { left?: boolean; right?: boolean; onSwipeRight?: () => void }) => {
        if (dismissible && (!e.isPrimary || e.button !== 0)) return;
        suppressClickRef.current = false;
        if (openId && openId !== id) close();
        let base = openId === id ? -width : 0;
        // Pick up an in-flight snap at its visible position.
        if (dismissible) {
            const content = getContent(e.currentTarget);
            const matrix = content && getComputedStyle(content).transform;
            if (matrix && matrix !== "none") base = new DOMMatrixReadOnly(matrix).m41;
        }
        gestureRef.current = {
            id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, base,
            locked: false, offset: base, direction: null,
            left: opts?.left !== false,
            right: opts?.right === true,
            onSwipeRight: opts?.onSwipeRight ?? null,
        };
    };

    const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const g = gestureRef.current;
        if (!g || g.pointerId !== e.pointerId) return;
        const dx = e.clientX - g.startX;
        const dy = e.clientY - g.startY;
        if (!g.locked) {
            // 竖向意图（滚动/长按排序）时放弃手势；横向超过阈值才锁定
            if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
                gestureRef.current = null;
                return;
            }
            if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy)) return;
            // 方向约束：左滑需该行允许左滑，右滑需该行允许右滑
            if (dx < 0 && !g.left) return;
            if (dx > 0 && !g.right && !(dismissible && g.base < 0)) return;
            g.locked = true;
            g.direction = dx < 0 || (dismissible && g.base < 0) ? "left" : "right";
            // Dismissible rows keep actions mounted, so dragging needs no list render.
            if (!dismissible) setSwipingId(g.id);
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        }
        if (e.cancelable) e.preventDefault();
        const content = getContent(e.currentTarget);
        if (!content) return;
        // 左滑露右侧操作；右滑向右位移（多选选中手势）
        g.offset = g.direction === "right"
            ? Math.min(width, Math.max(0, g.base + dx))
            : Math.min(0, Math.max(-width, g.base + dx));
        content.style.transition = "none";
        content.style.transform = `translateX(${g.offset}px)`;
    };

    const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
        const g = gestureRef.current;
        if (!g || g.pointerId !== e.pointerId) return;
        gestureRef.current = null;
        if (!g.locked) return;
        suppressClickRef.current = true;
        const content = getContent(e.currentTarget);
        if (dismissible) {
            const dx = e.clientX - g.startX;
            const open = e.type !== "pointerup" ? openId === g.id
                : Math.abs(dx) >= 28 ? dx < 0 : g.offset < -width / 2;
            if (content) {
                content.style.transition = "transform 180ms cubic-bezier(.2,.8,.2,1)";
                content.style.transform = `translateX(${open ? -width : 0}px)`;
            }
            openRow.current = open ? e.currentTarget : null;
            setOpenId(open ? g.id : null);
            return;
        }
        // 右滑超过阈值 → 触发右滑回调（多选选中），随后回弹
        if (g.direction === "right" && g.offset > width / 2) {
            const onRight = g.onSwipeRight;
            if (content) {
                content.style.transition = "transform 0.2s ease";
                content.style.transform = "translateX(0px)";
            }
            const id = g.id;
            setOpenId(null);
            window.setTimeout(() => setSwipingId(cur => (cur === id ? null : cur)), 220);
            onRight?.();
            return;
        }
        const open = g.offset < -width / 2;
        if (content) {
            content.style.transition = "transform 0.2s ease";
            content.style.transform = `translateX(${open ? -width : 0}px)`;
        }
        if (open) {
            setOpenId(g.id);
        } else {
            const id = g.id;
            setOpenId(null);
            // 等回弹动画结束再卸载按钮，避免闪烁
            window.setTimeout(() => setSwipingId(cur => (cur === id ? null : cur)), 220);
        }
    };

    // 横滑结束后浏览器可能补发一次 click，交由行内 onClick 消费掉
    const consumeClickSuppression = () => {
        if (!suppressClickRef.current) return false;
        suppressClickRef.current = false;
        return true;
    };

    return {
        width,
        dismissible,
        openId,
        swipingId,
        close,
        onPointerDown,
        onPointerMove,
        onPointerEnd,
        consumeClickSuppression,
        isRevealed: (id: string) => swipingId === id || openId === id,
        isOpen: (id: string) => openId === id,
    };
}

export type SwipeActionsController = ReturnType<typeof useSwipeActions>;

export function SwipeActionRow({ controller, id, disabled, actions, slideActions, onTouchStart, onSwipeRight, rightSwipeEnabled = false, leftSwipeDisabled = false, children }: {
    controller: SwipeActionsController;
    id: string;
    disabled?: boolean;
    actions: ReactNode;
    slideActions?: boolean;
    onTouchStart?: (e: React.TouchEvent<HTMLDivElement>) => void;
    onSwipeRight?: () => void;
    rightSwipeEnabled?: boolean;
    leftSwipeDisabled?: boolean;
    children: ReactNode;
}) {
    const controls = (controller.dismissible || controller.isRevealed(id)) && (
        <div className="ui-swipe-actions" inert={controller.dismissible && (!controller.isOpen(id) || disabled)}>
            {actions}
        </div>
    );
    return (
        <div
            className="ui-swipe-wrap"
            data-swipe-id={id}
            onTouchStart={onTouchStart}
            onPointerDown={disabled ? undefined : (e) => controller.onPointerDown(e, id, { left: !leftSwipeDisabled, right: rightSwipeEnabled, onSwipeRight })}
            onPointerMove={disabled ? undefined : controller.onPointerMove}
            onPointerUp={disabled ? undefined : controller.onPointerEnd}
            onPointerCancel={disabled ? undefined : controller.onPointerEnd}
            onLostPointerCapture={controller.dismissible ? e => {
                if (e.target === e.currentTarget) controller.onPointerEnd(e);
            } : undefined}
            onClickCapture={controller.dismissible ? e => {
                if (e.detail && controller.consumeClickSuppression()) {
                    e.preventDefault();
                    e.stopPropagation();
                }
            } : undefined}
        >
            {!slideActions && controls}
            <div
                className="ui-swipe-content"
                style={{
                    transform: `translateX(${controller.isOpen(id) ? -controller.width : 0}px)`,
                    transition: controller.dismissible ? "transform 180ms cubic-bezier(.2,.8,.2,1)" : "transform 0.2s ease",
                }}
            >
                {children}
                {slideActions && controls}
            </div>
        </div>
    );
}
