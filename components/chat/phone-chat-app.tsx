"use client";
import {reversePageIntent} from "@/lib/reverse-phone-state";
import {useAppBack} from "@/lib/back-navigation";
import { CHAT_APPEARANCE_OPEN, CHAT_APPEARANCE_UPDATED, loadChatNightMode, saveChatNightMode } from "@/lib/chat-appearance";
import "@/styles/chat-night.css";

import { memo, useState, useEffect, useRef } from "react";
import { ChatMessageList } from "./chat-message-list";
import { ChatContactsList } from "./chat-contacts-list";
import { MomentsFeed } from "./moments-feed";
import { ChatRoom } from "./chat-room";
import { MascotChatRoom } from "./mascot-chat-room";
import { UserProfilePanel } from "./user-profile-panel";
import { ChatSession, loadChatSessions, pushChatMessage, hydrateChatStorage, markChatSessionRead, setActiveChatSessionId } from "@/lib/chat-storage";
import { notifyMascotPageContext } from "@/lib/mascot-events";
import { loadCharacters } from "@/lib/character-storage";
import { SessionCustomCSS } from "@/components/ui/session-custom-css";
import { kvGet } from "@/lib/kv-db";
import { formatXiaohongshuShareForPrompt, type ChatSharePayload } from "@/lib/chat-share";
import { CHAT_OPEN_SESSION_EVENT, CHAT_OPEN_ADD_CONTACT_EVENT } from "@/lib/chat-notification-events";
import { CHAT_SESSIONS_MERGED_EVENT, type ChatSessionsMergedDetail } from "@/lib/chat-session-merge";
import { getMascotSettingsSnapshot } from "@/lib/mascot-settings";

type TabKey = "messages" | "contacts" | "feeds" | "me";

export type PhoneChatAppProps = {
    onClose: () => void;
    initialSessionId?: string | null;
    onSessionChange?: (session: ChatSession | null) => void;
    sharePayload?: ChatSharePayload | null;
    onShareDone?: () => void;
};

export const PhoneChatApp = memo(function PhoneChatApp({ onClose, initialSessionId, onSessionChange, sharePayload, onShareDone }: PhoneChatAppProps) {
    const appRoot=useRef<HTMLDivElement>(null);
    useAppBack(()=>{if(activeSession){setActiveSession(null);setActiveTab("messages");}else if(appearanceOpen)setAppearanceOpen(false);else onClose();},()=>!!appRoot.current?.getClientRects().length,15);
    useEffect(()=>{const fn=(event:Event)=>{const d=(event as CustomEvent).detail||{};if(d.app!=='chat'||!appRoot.current?.getClientRects().length)return;if(d.view==='thread'&&d.sessionId){const session=loadChatSessions().find(s=>s.id===d.sessionId);if(session){setActiveSession(session);setActiveTab('messages');}}else{setActiveSession(null);setActiveTab(d.view==='feeds'?'feeds':d.view==='contacts'?'contacts':'messages');}};window.addEventListener('rabbit-reverse-page',fn);if(reversePageIntent())fn(new CustomEvent('rabbit-reverse-page',{detail:reversePageIntent()}));return()=>window.removeEventListener('rabbit-reverse-page',fn);},[]);
    useEffect(()=>{const share=()=>{if(!appRoot.current?.getClientRects().length)return;setActiveSession(null);setActiveTab('feeds');};window.addEventListener('chat-screenshot-to-moments',share);return()=>window.removeEventListener('chat-screenshot-to-moments',share);},[]);
    const [activeTab, setActiveTab] = useState<TabKey>("contacts");
    const [activeSession, setActiveSession] = useState<ChatSession | null>(null);
    const [activeMascot, setActiveMascot] = useState(false);
    useEffect(()=>{if(!initialSessionId)return;const s=loadChatSessions().find(s=>s.id===initialSessionId);if(s){setActiveSession(s);setActiveTab("messages");}},[initialSessionId]);
    // Chat app-level custom CSS (affects all chat pages, lower priority than per-session CSS)
    const [chatAppCSS, setChatAppCSS] = useState(() =>
        typeof window !== "undefined" ? kvGet("chat-app-custom-css") || "" : ""
    );
    // Cache all visited sessions so their ChatRoom stays mounted (hidden)
    const [visitedSessions, setVisitedSessions] = useState<Map<string, ChatSession>>(new Map());
    const [dbReady, setDbReady] = useState(false);
    const [nightMode, setNightMode] = useState(loadChatNightMode);
    useEffect(() => {
        const sync = () => setNightMode(loadChatNightMode());
        window.addEventListener(CHAT_APPEARANCE_UPDATED, sync);
        sync();
        return () => window.removeEventListener(CHAT_APPEARANCE_UPDATED, sync);
    }, []);

    const [appearanceOpen, setAppearanceOpen] = useState(false);
    useEffect(() => {
        const open = () => setAppearanceOpen(true);
        const close = (event: KeyboardEvent) => { if (event.key === "Escape") setAppearanceOpen(false); };
        window.addEventListener(CHAT_APPEARANCE_OPEN, open);
        window.addEventListener("keydown", close);
        return () => { window.removeEventListener(CHAT_APPEARANCE_OPEN, open); window.removeEventListener("keydown", close); };
    }, []);
    // Hydrate IndexedDB → in-memory caches on mount
    useEffect(() => {
        hydrateChatStorage().then(() => {
            setNightMode(loadChatNightMode());
            setDbReady(true);
            // Resolve initial session after hydration
            if (initialSessionId) {
                const s = loadChatSessions().find(s => s.id === initialSessionId);
                if (s) setActiveSession(s);
            }
        });
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // React to external session navigation (e.g., incoming call acceptance)
    // Only fires when initialSessionId CHANGES after mount (mount case handled by hydration above)
    const prevInitSessionId = useRef(initialSessionId);
    useEffect(() => {
        if (initialSessionId === prevInitSessionId.current) return;
        prevInitSessionId.current = initialSessionId;
        if (!dbReady) return;
        if (!initialSessionId) {
            setActiveSession(null);
            return;
        }
        const s = loadChatSessions().find(s => s.id === initialSessionId);
        if (s) setActiveSession(s);
    }, [initialSessionId, dbReady]);

    // When sharePayload is set, switch to contacts tab (and close any open chat room)
    useEffect(() => {
        if (sharePayload) {
            setActiveSession(null);
            setActiveMascot(false);
            setActiveTab("contacts");
        }
    }, [sharePayload]);

    useEffect(() => {
        const handler = (e: Event) => {
            const sessionId = (e as CustomEvent<{ sessionId?: string }>).detail?.sessionId;
            if (!sessionId) return;
            const session = loadChatSessions().find(s => s.id === sessionId);
            if (!session) return;
            setActiveMascot(false);
            setActiveSession(session);
            setActiveTab("messages");
        };
        window.addEventListener(CHAT_OPEN_SESSION_EVENT, handler);
        return () => window.removeEventListener(CHAT_OPEN_SESSION_EVENT, handler);
    }, []);

    // 重复会话被合并：被删会话的聊天室缓存一并卸载
    useEffect(() => {
        const handler = (e: Event) => {
            const removed = (e as CustomEvent<ChatSessionsMergedDetail>).detail?.removedSessionIds;
            if (!removed?.length) return;
            const removedSet = new Set(removed);
            setVisitedSessions(prev => {
                if (![...prev.keys()].some(id => removedSet.has(id))) return prev;
                const next = new Map(prev);
                removedSet.forEach(id => next.delete(id));
                return next;
            });
            setActiveSession(prev => (prev && removedSet.has(prev.id) ? null : prev));
        };
        window.addEventListener(CHAT_SESSIONS_MERGED_EVENT, handler);
        return () => window.removeEventListener(CHAT_SESSIONS_MERGED_EVENT, handler);
    }, []);

    // 名片点击「加好友」：关会话、切联系人 tab，待添加角色经 prop 交给列表打开添加页
    const [pendingAddContactId, setPendingAddContactId] = useState<string | null>(null);
    // 名片来源的原聊天室：添加页按返回时回到这里
    const addContactReturnSessionRef = useRef<string | null>(null);
    const activeSessionIdRef = useRef<string | null>(null);
    activeSessionIdRef.current = activeSession?.id ?? null;
    useEffect(() => {
        const handler = (e: Event) => {
            const characterId = (e as CustomEvent<{ characterId?: string }>).detail?.characterId;
            if (!characterId) return;
            addContactReturnSessionRef.current = activeSessionIdRef.current;
            setActiveSession(null);
            setActiveMascot(false);
            setActiveTab("contacts");
            setPendingAddContactId(characterId);
        };
        window.addEventListener(CHAT_OPEN_ADD_CONTACT_EVENT, handler);
        return () => window.removeEventListener(CHAT_OPEN_ADD_CONTACT_EVENT, handler);
    }, []);

    // Notify parent of session changes + cache visited session + push mascot context
    useEffect(() => {
        onSessionChange?.(activeSession);
        if (activeSession) {
            setActiveMascot(false);
            setVisitedSessions(prev => {
                if (prev.has(activeSession.id)) return prev;
                const next = new Map(prev);
                next.set(activeSession.id, activeSession);
                return next;
            });
            // Push session info to mascot context so 小卷 can access sessionId
            const chars = loadCharacters();
            const char = chars.find(c => c.id === activeSession.contactId);
            notifyMascotPageContext({
                page: "chat",
                mode: "chatting",
                label: `聊天 · ${(activeSession as Record<string, unknown>).alias as string || char?.name || "对话"}`,
                fields: { sessionId: activeSession.id, contactId: activeSession.contactId },
            });
        }
    }, [activeSession]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const sessionId = activeSession?.id ?? null;
        setActiveChatSessionId(sessionId);
        if (sessionId) markChatSessionRead(sessionId);
    }, [activeSession?.id]);

    useEffect(() => () => setActiveChatSessionId(null), []);

    useEffect(() => {
        const markVisibleRoomRead = () => {
            if (document.visibilityState !== "visible") return;
            const sessionId = activeSessionIdRef.current;
            if (sessionId) markChatSessionRead(sessionId);
        };
        document.addEventListener("visibilitychange", markVisibleRoomRead);
        return () => document.removeEventListener("visibilitychange", markVisibleRoomRead);
    }, []);

    useEffect(() => {
        if (!activeMascot) return;
        onSessionChange?.(null);
        notifyMascotPageContext({
            page: "chat",
            mode: "chatting",
            label: `聊天 · ${getMascotSettingsSnapshot().nickname || "AI助手"}`,
            fields: { sessionId: "mascot", contactId: "mascot" },
        });
    }, [activeMascot]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleSelectContact = (sess: ChatSession | null) => {
        if (sharePayload && sess) {
            if (sharePayload.type === "music") {
                pushChatMessage({
                    sessionId: sess.id,
                    role: "user",
                    content: "",
                    mediaType: "music_share",
                    mediaData: {
                        musicTitle: sharePayload.title,
                        musicArtist: sharePayload.artist,
                        label: `${sharePayload.title} - ${sharePayload.artist}`,
                    },
                });
            } else {
                const content = formatXiaohongshuShareForPrompt({
                    author: sharePayload.authorName,
                    title: sharePayload.title,
                    body: sharePayload.body,
                    description: sharePayload.description,
                });
                pushChatMessage({
                    sessionId: sess.id,
                    role: "user",
                    content,
                    mediaType: "xiaohongshu_note_share",
                    mediaData: {
                        xiaohongshuAuthor: sharePayload.authorName,
                        xiaohongshuTitle: sharePayload.title,
                        xiaohongshuBody: sharePayload.body,
                        xiaohongshuDescription: sharePayload.description,
                        xiaohongshuNoteType: sharePayload.noteType,
                        xiaohongshuTags: sharePayload.tags,
                        xiaohongshuImageAssetId: sharePayload.imageAssetId,
                        xiaohongshuCoverIcon: sharePayload.coverIcon,
                        xiaohongshuTone: sharePayload.tone,
                    },
                });
            }
            window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId: sess.id } }));
            onShareDone?.();
        }
        setActiveMascot(false);
        setActiveSession(sess);
        setActiveTab("messages");
    };

    const handleSelectMascot = () => {
        setActiveSession(null);
        setActiveMascot(true);
        setActiveTab("messages");
    };

    // Listen for CSS updates from settings panel
    useEffect(() => {
        const onCSSUpdate = () => setChatAppCSS(kvGet("chat-app-custom-css") || "");
        window.addEventListener("chat-app-css-updated", onCSSUpdate);
        return () => window.removeEventListener("chat-app-css-updated", onCSSUpdate);
    }, []);

    // Wait for IndexedDB hydration before rendering
    if (!dbReady) return null;

    return (
        <div ref={appRoot}
            data-chat-theme={nightMode ? "dark" : "light"}
            className="chat-app absolute inset-0 flex flex-col overflow-hidden z-10"
            {...(activeSession || activeMascot ? { "data-room-active": "" } : {})}
        >
            {/* Homepage appearance CSS is the lowest chat styling layer. */}
            {chatAppCSS && <SessionCustomCSS css={chatAppCSS} scope=".chat-app" />}
            {appearanceOpen && <div className="chat-appearance-scrim" onClick={() => setAppearanceOpen(false)}><section role="dialog" aria-modal="true" aria-labelledby="chat-appearance-title" className="chat-appearance-dialog" onClick={event => event.stopPropagation()}><h2 id="chat-appearance-title">{nightMode ? "切换日间模式" : "切换夜间模式"}</h2><div className="chat-appearance-actions"><button type="button" autoFocus onClick={() => {const next = !nightMode;saveChatNightMode(next);setNightMode(next);setAppearanceOpen(false);}}>确认</button><button type="button" onClick={() => setAppearanceOpen(false)}>取消</button></div></section></div>}
            {/* The Main Content Area */}
            <div className="chat-main-content relative flex-1 flex flex-col overflow-hidden" {...(activeSession || activeMascot ? { "data-covered-by-room": "" } : {})}>
                {activeTab === "messages" && <ChatMessageList onCloseApp={onClose} activeSession={activeSession} onSelectSession={(session) => { setActiveMascot(false); setActiveSession(session); }} onSelectMascot={handleSelectMascot} />}
                {activeTab === "contacts" && (
                    <ChatContactsList
                        onCloseApp={onClose}
                        onSelectSession={handleSelectContact}
                        onSelectMascot={handleSelectMascot}
                        onOpenMoments={() => setActiveTab("feeds")}
                        pendingAddContactId={pendingAddContactId}
                        onPendingAddContactConsumed={() => setPendingAddContactId(null)}
                        onPendingAddContactBack={() => {
                            const sessionId = addContactReturnSessionRef.current;
                            addContactReturnSessionRef.current = null;
                            if (!sessionId) return;
                            const session = loadChatSessions().find(s => s.id === sessionId);
                            if (!session) return;
                            setActiveSession(session);
                            setActiveTab("messages");
                        }}
                    />
                )}
                {activeTab === "feeds" && <MomentsFeed onCloseApp={onClose} />}
                {activeTab === "me" && <UserProfilePanel onClose={() => setActiveTab("contacts")} />}
            </div>

            {/* Bottom Navigation Bar — hide when inside a chat room */}
            <nav className="chat-tab-bar chat-bottom-glass-bar" data-ui="nav">
                <button
                    className={`chat-tab ${activeTab === "contacts" ? "chat-tab-active" : ""}`}
                    onClick={() => setActiveTab("contacts")}
                    type="button"
                    aria-label="联系人"
                    aria-current={activeTab === "contacts" ? "page" : undefined}
                >
                    <span className="kkt-nav-glyph kkt-nav-contacts" aria-hidden="true" />
                </button>
                <button
                    className={`chat-tab ${activeTab === "messages" ? "chat-tab-active" : ""}`}
                    onClick={() => setActiveTab("messages")}
                    type="button"
                    aria-label="消息"
                    aria-current={activeTab === "messages" ? "page" : undefined}
                >
                    <span className="kkt-nav-glyph kkt-nav-messages" aria-hidden="true" />
                </button>
                <button
                    className={`chat-tab ${activeTab === "feeds" ? "chat-tab-active" : ""}`}
                    onClick={() => setActiveTab("feeds")}
                    type="button"
                    aria-label="动态"
                    aria-current={activeTab === "feeds" ? "page" : undefined}
                >
                    <span className="kkt-nav-glyph kkt-nav-feeds" aria-hidden="true" />
                </button>
                <button
                    className={`chat-tab ${activeTab === "me" ? "chat-tab-active" : ""}`}
                    onClick={() => setActiveTab("me")}
                    type="button"
                    aria-label="主页"
                    aria-current={activeTab === "me" ? "page" : undefined}
                >
                    <span className="kkt-nav-glyph kkt-nav-more" aria-hidden="true" />
                </button>
            </nav>

            {/* Chat Rooms — all visited sessions stay mounted, only active one is visible */}
            {[...visitedSessions.values()].map(sess => (
                <div key={sess.id} style={{ display: activeSession?.id === sess.id ? undefined : 'none' }} className="chat-room-layer absolute inset-0">
                    <ChatRoom
                        session={sess}
                        onBack={() => setActiveSession(null)}
                        onDeleted={() => {
                            // 会话已删除：把缓存的聊天室一并卸载，避免僵尸挂载
                            setVisitedSessions(prev => {
                                const next = new Map(prev);
                                next.delete(sess.id);
                                return next;
                            });
                            setActiveSession(null);
                        }}
                    />
                </div>
            ))}
            {activeMascot && (
                <div className="chat-room-layer absolute inset-0">
                    <MascotChatRoom
                        onBack={() => setActiveMascot(false)}
                        onDeleted={() => setActiveMascot(false)}
                    />
                </div>
            )}
        </div>
    );
});

