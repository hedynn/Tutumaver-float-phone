"use client";

import { useEffect, useRef } from "react";

type MeetingInviteEnvelopeProps = {
    inviter: string;
    description: string;
    pending: boolean;
    result: string;
    onAction?: (action: "accept" | "decline") => void;
};

/** The native rendering only. The chat room still owns the invite status and the response. */
export function MeetingInviteEnvelope({ inviter, description, pending, result, onAction }: MeetingInviteEnvelopeProps) {
    const envelopeRef = useRef<HTMLButtonElement>(null);
    const drawRef = useRef<HTMLSpanElement>(null);
    const letterRef = useRef<HTMLDialogElement>(null);
    const paperRef = useRef<HTMLElement>(null);

    useEffect(() => {
        if (!pending && letterRef.current?.open) letterRef.current.close();
    }, [pending]);

    function showLetter() {
        const letter = letterRef.current;
        if (!letter?.isConnected || letter.open) return;
        letter.showModal();
        paperRef.current?.focus({ preventScroll: true });
    }

    async function openEnvelope() {
        const envelope = envelopeRef.current;
        if (!envelope || envelope.hasAttribute("data-opening") || letterRef.current?.open) return;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            showLetter();
            return;
        }
        envelope.setAttribute("data-opening", "");
        const animations = drawRef.current?.getAnimations?.() ?? [];
        await Promise.allSettled(animations.map(animation => animation.finished));
        envelope.removeAttribute("data-opening");
        if (envelope.isConnected) showLetter();
    }

    return (
        <section className="meeting-invite-card">
            <button
                ref={envelopeRef}
                type="button"
                className="meeting-invite-envelope"
                aria-haspopup="dialog"
                aria-label={`打开${inviter}的邀约`}
                onClick={() => void openEnvelope()}
            >
                <span className="meeting-invite-envelope-back" aria-hidden="true" />
                <span className="meeting-invite-flap" aria-hidden="true"><span className="meeting-invite-wax" /></span>
                <span ref={drawRef} className="meeting-invite-letter-peek" aria-hidden="true"><i /><i /><i /></span>
                <span className="meeting-invite-pocket" aria-hidden="true" />
            </button>
            <dialog
                ref={letterRef}
                className="meeting-invite-letter"
                aria-label={`${inviter}的邀约`}
                onClick={event => {
                    event.stopPropagation();
                    if (event.target === event.currentTarget) event.currentTarget.close();
                }}
                onClose={() => envelopeRef.current?.focus({ preventScroll: true })}
            >
                <div className="meeting-invite-letter-tools">
                    <button type="button" className="meeting-invite-letter-close" aria-label="收起信纸" onClick={() => letterRef.current?.close()}>
                        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m6 6 12 12M18 6 6 18" /></svg>
                    </button>
                </div>
                <article ref={paperRef} className="meeting-invite-paper" tabIndex={-1}>
                    {description && <p className="meeting-invite-letter-text">{description}</p>}
                    <p className="meeting-invite-signature">{inviter}</p>
                    {pending ? onAction && (
                        <footer className="meeting-invite-actions">
                            <button type="button" onClick={() => onAction("decline")}>婉拒</button>
                            <button type="button" data-primary onClick={() => onAction("accept")}>同意见面</button>
                        </footer>
                    ) : <p className="meeting-invite-result">{result}</p>}
                </article>
            </dialog>
        </section>
    );
}
