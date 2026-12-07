// components/music/music-player.tsx — Full-screen immersive music player
// Two visual states: cover (ambient flowing background) and glow lyrics.
// A vinyl mode is kept as a switchable style for nostalgia.
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {useAppBack} from "@/lib/back-navigation";
import {openMusicEnabled} from "@/lib/openmusic-service";
import {alignMusicLyrics} from "@/lib/music-lyrics";
import {MusicSourceBadge,MusicToast} from "./music-sources";
import { useMusicPlayer, type PlayMode } from "@/lib/music-context";
import { scrollElementWithinContainer } from "@/lib/dom-scroll";
import { kvGet, kvSet } from "@/lib/kv-db";
import { extractCoverPalette, DEFAULT_COVER_PALETTE, type CoverPalette } from "@/lib/cover-color";
import {
    getNeteasePlayInfo, isNeteaseConfigured, getNeteaseSongDetail,
} from "@/lib/music-service";
import MusicCommentsPage from "./music-comments";
import MusicArtistPage from "./music-artist";
import { loadMusicBg, playerBgStyle, MUSIC_BG_EVENT, type MusicBgConfig } from "@/lib/music-bg";
import MusicShareSheet from "./music-share-sheet";
import { endListenSession, formatListenDuration, useListenSessions } from "@/lib/together-listening";
import { loadCharacters } from "@/lib/character-storage";
import { resolveChatCharacterAvatar, resolveChatCharacterDisplayName } from "@/lib/chat-profile-storage";
import { loadChatSessions, resolveChatUserAvatar } from "@/lib/chat-storage";
import { resolveUserIdentity } from "@/lib/settings-storage";

const PLAY_MODE_ICONS: Record<PlayMode, { svg: string; label: string }> = {
    sequence: {
        svg: `<path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
        label: "顺序播放",
    },
    "repeat-all": {svg: `<path d="M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3" stroke="currentColor" stroke-width="1.5" fill="none"/>`,label:"全部循环"},
    shuffle: {
        svg: `<path d="M18 4l3 3-3 3M18 14l3 3-3 3M3 7h3a5 5 0 0 1 5 5 5 5 0 0 0 5 5h5M21 7h-5a5 5 0 0 0-3.16 1.13M3 17h3a5 5 0 0 0 3.16-1.13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
        label: "随机播放",
    },
    "repeat-one": {
        svg: `<path d="M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/><text x="12" y="15" text-anchor="middle" fill="currentColor" font-size="8" font-weight="bold">1</text>`,
        label: "单曲循环",
    },
};

const WAVE_BAR_COUNT = 44;

/** Deterministic waveform heights per track so the bar shape is stable. */
function waveHeights(seedText: string): number[] {
    let seed = 0;
    for (let i = 0; i < seedText.length; i++) seed = (seed * 31 + seedText.charCodeAt(i)) % 100000;
    const heights: number[] = [];
    for (let i = 0; i < WAVE_BAR_COUNT; i++) {
        const v = Math.abs(Math.sin(seed * 0.37 + i * 0.9) * 0.6 + Math.sin(seed * 0.11 + i * 2.3) * 0.4);
        heights.push(6 + Math.round(v * 16));
    }
    return heights;
}


type PlayerStyle = "modern" | "vinyl";
type BodyView = "cover" | "lyrics";

export default function MusicPlayer() {
    const player = useMusicPlayer();
    useAppBack(player.closeFullPlayer,()=>player.showFullPlayer,28);
    const progressRef = useRef<HTMLDivElement>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [dragTime, setDragTime] = useState(0);
    const [view, setView] = useState<BodyView>("cover");
    const [playerStyle, setPlayerStyle] = useState<PlayerStyle>(() =>
        (typeof window !== "undefined" && kvGet("music-player-style") === "vinyl") ? "vinyl" : "modern");
    const [showQueue, setShowQueue] = useState(false);
    const [showComments, setShowComments] = useState(false);
    const [artistView, setArtistView] = useState<{ id: number; name: string } | null>(null);
    const [palette, setPalette] = useState<CoverPalette>(DEFAULT_COVER_PALETTE);
    const [bgCfg, setBgCfg] = useState<MusicBgConfig>(() => loadMusicBg());
    const [showShareSheet, setShowShareSheet] = useState(false);
    const listening = useListenSessions().find(s => !s.endedAt) || null;
    const [listeningNow, setListeningNow] = useState(Date.now());
    useEffect(() => {
        if (!listening) return;
        setListeningNow(Date.now());
        const timer = window.setInterval(() => setListeningNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [listening?.id]);
    const listeningChar = listening ? loadCharacters().find(c => c.id === listening.characterId) : null;
    const listeningName = listeningChar ? resolveChatCharacterDisplayName(listeningChar) : "对方";
    const listeningAvatar = resolveChatCharacterAvatar(listeningChar);
    const userAvatar = listening ? resolveChatUserAvatar(loadChatSessions().find(s => s.contactId === listening.characterId), resolveUserIdentity()?.avatarUrl) : "";

    useEffect(() => {
        const handleBgChange = () => setBgCfg(loadMusicBg());
        window.addEventListener(MUSIC_BG_EVENT, handleBgChange);
        return () => window.removeEventListener(MUSIC_BG_EVENT, handleBgChange);
    }, []);

    // kv cache hydrates asynchronously from IndexedDB — the initial read above
    // may run before it's ready, silently dropping the saved vinyl preference
    // and custom background. Re-read a few times until hydration has settled.
    useEffect(() => {
        const timers = [300, 1200, 3000].map(ms => setTimeout(() => {
            const stored = kvGet("music-player-style");
            if (stored === "vinyl" || stored === "modern") {
                setPlayerStyle(prev => (prev === stored ? prev : stored));
            }
            setBgCfg(prev => {
                const fresh = loadMusicBg();
                return JSON.stringify(prev) === JSON.stringify(fresh) ? prev : fresh;
            });
        }, ms));
        return () => timers.forEach(clearTimeout);
    }, []);
    const [musicToast, setMusicToast] = useState<string | null>(null);
    const [pendingPlayTrackId, setPendingPlayTrackId] = useState<string | null>(null);
    const musicToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const musicLoadingFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const currentTime = isDragging ? dragTime : player.currentTime;
    const progress = player.duration > 0 ? currentTime / player.duration : 0;

    const formatTime = (s: number) => {
        if (!s || !isFinite(s)) return "0:00";
        const m = Math.floor(s / 60);
        const sec = Math.floor(s % 60);
        return `${m}:${sec.toString().padStart(2, "0")}`;
    };

    const clearMusicToast = useCallback(() => {
        if (musicToastTimerRef.current) clearTimeout(musicToastTimerRef.current);
        if (musicLoadingFallbackRef.current) clearTimeout(musicLoadingFallbackRef.current);
        musicToastTimerRef.current = null;
        musicLoadingFallbackRef.current = null;
        setMusicToast(null);
        setPendingPlayTrackId(null);
    }, []);

    const showMusicToast = useCallback((text: string, duration = 2000) => {
        if (musicToastTimerRef.current) clearTimeout(musicToastTimerRef.current);
        if (musicLoadingFallbackRef.current) clearTimeout(musicLoadingFallbackRef.current);
        musicToastTimerRef.current = null;
        musicLoadingFallbackRef.current = null;
        setPendingPlayTrackId(null);
        setMusicToast(text);
        if (duration > 0) {
            musicToastTimerRef.current = setTimeout(() => {
                setMusicToast(null);
                musicToastTimerRef.current = null;
            }, duration);
        }
    }, []);

    const beginMusicLoadingToast = useCallback((trackId: string) => {
        if (musicToastTimerRef.current) clearTimeout(musicToastTimerRef.current);
        if (musicLoadingFallbackRef.current) clearTimeout(musicLoadingFallbackRef.current);
        musicToastTimerRef.current = null;
        setPendingPlayTrackId(trackId);
        setMusicToast("加载音乐中...");
        musicLoadingFallbackRef.current = setTimeout(() => {
            setMusicToast(null);
            setPendingPlayTrackId(null);
            musicLoadingFallbackRef.current = null;
        }, 8000);
    }, []);

    useEffect(() => {
        if (!pendingPlayTrackId || player.currentTrack?.id !== pendingPlayTrackId) return;
        clearMusicToast();
    }, [clearMusicToast, pendingPlayTrackId, player.currentTrack?.id]);

    useEffect(() => () => {
        if (musicToastTimerRef.current) clearTimeout(musicToastTimerRef.current);
        if (musicLoadingFallbackRef.current) clearTimeout(musicLoadingFallbackRef.current);
    }, []);

    // ── Ambient palette from cover art ──
    const coverUrl = player.currentTrack?.coverUrl;
    useEffect(() => {
        let cancelled = false;
        extractCoverPalette(coverUrl).then(p => { if (!cancelled) setPalette(p); });
        return () => { cancelled = true; };
    }, [coverUrl]);

    // ── Comment count for current track ──
    const isNeteaseTrack = player.currentTrack?.id?.startsWith("netease_") ?? false;
    const qqMid=openMusicEnabled()&&player.currentTrack?.id.startsWith("qq_")?(player.currentTrack.platformId||player.currentTrack.id.slice(3)):undefined;
    const neteaseId = isNeteaseTrack ? parseInt(player.currentTrack!.id.replace("netease_", ""), 10) : 0;

    useEffect(() => {
        setShowComments(false);
        setArtistView(null);
    }, [neteaseId,qqMid]);

    const getTimeFromEvent = useCallback((clientX: number) => {
        const bar = progressRef.current;
        if (!bar || !player.duration) return 0;
        const rect = bar.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        return ratio * player.duration;
    }, [player.duration]);

    const handleProgressDown = useCallback((e: React.PointerEvent) => {
        e.preventDefault();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        const time = getTimeFromEvent(e.clientX);
        setDragTime(time);
        setIsDragging(true);
    }, [getTimeFromEvent]);

    const handleProgressMove = useCallback((e: React.PointerEvent) => {
        if (!isDragging) return;
        setDragTime(getTimeFromEvent(e.clientX));
    }, [isDragging, getTimeFromEvent]);

    const handleProgressUp = useCallback((e: React.PointerEvent) => {
        if (!isDragging) return;
        const time = getTimeFromEvent(e.clientX);
        setDragTime(time);
        player.seek(time);
        setIsDragging(false);
    }, [isDragging, getTimeFromEvent, player]);

    const cyclePlayMode = useCallback(() => {
        const modes: PlayMode[] = ["sequence", "repeat-all", "shuffle", "repeat-one"];
        const idx = modes.indexOf(player.playMode);
        player.setPlayMode(modes[(idx + 1) % modes.length]);
    }, [player]);

    const togglePlayerStyle = useCallback(() => {
        setPlayerStyle(prev => {
            const next: PlayerStyle = prev === "modern" ? "vinyl" : "modern";
            try { kvSet("music-player-style", next); } catch { /* ignore */ }
            showMusicToast(next === "vinyl" ? "已切换为黑胶唱片样式" : "已切换为现代封面样式");
            return next;
        });
    }, [showMusicToast]);

    // ── Parse LRC lyrics ──
    const parsedLyrics=useMemo(()=>({current:alignMusicLyrics(player.currentTrack?.lyrics||'',player.currentTrack?.translatedLyrics||'')}),[player.currentTrack?.lyrics,player.currentTrack?.translatedLyrics]);
    const [showChinese,setShowChinese]=useState(true);
    const [activeLyricIdx,setActiveLyricIdx]=useState(-1);
    const lyricsContainerRef=useRef<HTMLDivElement>(null);

    useEffect(() => {
        const lyrics = parsedLyrics.current;
        if (lyrics.length === 0) { setActiveLyricIdx(-1); return; }
        let idx = -1;
        for (let i = lyrics.length - 1; i >= 0; i--) {
            if (player.currentTime >= lyrics[i].time) {
                idx = i;
                break;
            }
        }
        setActiveLyricIdx(idx);
    }, [player.currentTime]);

    // Auto-scroll lyrics
    useEffect(() => {
        if ((view !== "lyrics" && !listening) || activeLyricIdx < 0 || !lyricsContainerRef.current) return;
        const el = lyricsContainerRef.current.children[activeLyricIdx] as HTMLElement;
        if (el) scrollElementWithinContainer(lyricsContainerRef.current, el, { behavior: "smooth", block: "center" });
    }, [activeLyricIdx, view, listening?.id]);

    const handleLyricClick = useCallback((idx: number, e: React.MouseEvent) => {
        e.stopPropagation();
        const line = parsedLyrics.current[idx];
        if (line) player.seek(line.time);
    }, [player]);

    // Cosmetic likes are local to the player; never mutate platform playlists.
    const [visualLikes,setVisualLikes]=useState<Record<string,boolean>>({});
    const liked=!!(player.currentTrack&&visualLikes[player.currentTrack.id]);
    const handleLike=useCallback(()=>{const id=player.currentTrack?.id;if(id)setVisualLikes(prev=>({...prev,[id]:!prev[id]}));},[player.currentTrack?.id]);

    const openShare = useCallback(() => setShowShareSheet(true), []);

    const openArtistPage = useCallback(async () => {
        if (!player.currentTrack) return;
        if (!isNeteaseTrack || !isNeteaseConfigured()) {
            showMusicToast("本地歌曲暂无歌手主页");
            return;
        }
        const detail = await getNeteaseSongDetail(neteaseId);
        const first = detail?.artistList?.[0];
        if (!first) {
            showMusicToast("没有找到歌手信息");
            return;
        }
        setArtistView(first);
    }, [player.currentTrack, isNeteaseTrack, neteaseId, showMusicToast]);

    const track = player.currentTrack;
    const waveBars = useMemo(() => waveHeights(track?.id || "lumen"), [track?.id]);

    const getAdjacentTrack = (direction: "prev" | "next") => {
        if (player.queue.length === 0 || !player.currentTrack) return null;
        const idx = player.queue.findIndex(t => t.id === player.currentTrack!.id);
        if (idx < 0) return null;
        if (player.playMode === "shuffle") {
            return player.queue[Math.floor(Math.random() * player.queue.length)] ?? null;
        }
        const offset = direction === "next" ? 1 : -1;
        const nextIdx = (idx + offset + player.queue.length) % player.queue.length;
        return player.queue[nextIdx] ?? null;
    };

    const handleSwitchToTrack = useCallback(async (target: typeof player.currentTrack) => {
        if (!target) return;
        if (target.id.startsWith("netease_")) {
            beginMusicLoadingToast(target.id);
            const nid = parseInt(target.id.replace("netease_", ""), 10);
            const info = await getNeteasePlayInfo(nid);
            if (!info.url) {
                showMusicToast(info.reason || "加载失败，请稍后重试", 2600);
                return;
            }
            player.playUrl(info.url, target);
            if (info.trial) showMusicToast("VIP 歌曲，当前播放 30 秒试听", 2600);
            return;
        }
        player.playTrack(target);
    }, [beginMusicLoadingToast, player, showMusicToast]);

    const handlePrev = useCallback(() => {
        const target = getAdjacentTrack("prev");
        if (target?.id.startsWith("netease_")) {
            void handleSwitchToTrack(target);
            return;
        }
        player.prev();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [handleSwitchToTrack, player]);

    const handleNext = useCallback(() => {
        const target = getAdjacentTrack("next");
        if (target?.id.startsWith("netease_")) {
            void handleSwitchToTrack(target);
            return;
        }
        player.next();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [handleSwitchToTrack, player]);

    if (!track) return null;

    const hasLyrics = parsedLyrics.current.length > 0;
    const modeInfo = PLAY_MODE_ICONS[player.playMode];
    const activeLyricText = activeLyricIdx >= 0 ? parsedLyrics.current[activeLyricIdx]?.text : "";
    const customBg = playerBgStyle(bgCfg);
    const ambientVars = {
        "--mp-c1": palette[0],
        "--mp-c2": palette[1],
        "--mp-c3": palette[2],
        ...(customBg || {}),
    } as React.CSSProperties;

    return (
        <div className={`music-player mp-lumen${listening ? " mp-is-together" : ""}`} style={ambientVars}>
            <MusicToast message={musicToast} />

            {/* Ambient flowing background tinted by cover colors (hidden on custom bg) */}
            <div className="mp-ambient" aria-hidden="true">
                {!customBg && (
                    <>
                        <i className="mp-blob mp-blob-1" />
                        <i className="mp-blob mp-blob-2" />
                        <i className="mp-blob mp-blob-3" />
                    </>
                )}
                <span className="mp-grain" />
                <span className="mp-vignette" />
            </div>

            {/* Header */}
            <div className="mp-top">
                <button className="music-player-close" onClick={player.closeFullPlayer}>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                        <path d="M15 19 8 12l7-7" />
                    </svg>
                </button>
                <div className="mp-titles">
                    <div className="mp-song" {...(view === "lyrics" ? { "data-glow": "" } : {})}>{track.title}</div>
                    <button className="mp-artist" onClick={openArtistPage}>
                        {track.artist || "未知歌手"} <MusicSourceBadge track={track}/>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m9 5 7 7-7 7" /></svg>
                    </button>
                </div>
                <div className="mp-top-actions">
                    <button className="music-player-ctrl-btn mp-top-btn" onClick={togglePlayerStyle} title={playerStyle === "vinyl" ? "切换现代样式" : "切换黑胶样式"}>
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                            <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" />
                        </svg>
                    </button>
                </div>
            </div>

            {/* Body — cover / vinyl / glow lyrics */}
            <div className="mp-body">
                {listening ? (
                    <div className="mp-together-page">
                        <div className="mp-together-heading">
                            <div className="mp-together-people">
                                <div className="mp-together-avatar">{userAvatar ? <img src={userAvatar} alt="我" /> : "我"}</div>
                                <div className="mp-together-avatar">{listeningAvatar ? <img src={listeningAvatar} alt={listeningName} /> : listeningName.slice(0, 1)}</div>
                            </div>
                            <strong>与 {listeningName} 一起听</strong>
                            <span>已一起听 {formatListenDuration(listeningNow - listening.startedAt)}</span>
                        </div>
                        <div className="mp-together-lyrics">
                            {hasLyrics ? <div className="mp-lyrics" ref={lyricsContainerRef}>
                                {parsedLyrics.current.map((line, i) => <div key={i} className="mp-lyric-line" {...(i === activeLyricIdx ? { "data-active": "" } : Math.abs(i - activeLyricIdx) === 1 ? { "data-near": "" } : {})} onClick={e => handleLyricClick(i, e)}>{line.text || " "}{showChinese&&line.translation&&<small style={{display:"block",fontSize:".63em",opacity:.65,lineHeight:1.6,marginTop:6}}>{line.translation}</small>}</div>)}
                            </div> : <div className="mp-lyrics mp-lyrics-empty"><div className="mp-lyric-line" data-active="">一起听，让音乐替我们说话</div></div>}
                        </div>
                        <button className="mp-together-end" onClick={() => endListenSession("user")}>结束一起听</button>
                    </div>
                ) : view === "lyrics" ? (
                    <div className="mp-lyrics-wrap" onClick={() => setView("cover")}>
                        {hasLyrics ? (
                            <div className="mp-lyrics" ref={lyricsContainerRef}>
                                {parsedLyrics.current.map((line, i) => {
                                    const dist = Math.abs(i - activeLyricIdx);
                                    return (
                                        <div
                                            key={i}
                                            className="mp-lyric-line"
                                            {...(i === activeLyricIdx ? { "data-active": "" } : dist === 1 ? { "data-near": "" } : {})}
                                            onClick={(e) => handleLyricClick(i, e)}
                                        >
                                            {line.text || " "}{showChinese&&line.translation&&<small style={{display:"block",fontSize:".63em",opacity:.65,lineHeight:1.6,marginTop:6}}>{line.translation}</small>}
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="mp-lyrics mp-lyrics-empty">
                                <div className="mp-lyric-line" data-active="">暂无歌词</div>
                            </div>
                        )}
                    </div>
                ) : playerStyle === "vinyl" ? (
                    <div className="music-player-vinyl-area" onClick={() => setView("lyrics")}>
                        <div className="music-player-vinyl-glow" />
                        <div className="music-player-vinyl" {...(player.isPlaying ? { "data-spinning": "" } : {})}>
                            <div className="music-player-vinyl-groove music-player-vinyl-groove-1" />
                            <div className="music-player-vinyl-groove music-player-vinyl-groove-2" />
                            <div className="music-player-vinyl-groove music-player-vinyl-groove-3" />
                            <div className="music-player-vinyl-center">
                                {track.coverUrl ? (
                                    <img src={track.coverUrl} alt="" className="music-player-vinyl-cover" />
                                ) : (
                                    <div className="music-player-vinyl-cover-placeholder">
                                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1">
                                            <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
                                        </svg>
                                    </div>
                                )}
                            </div>
                            <div className="music-player-vinyl-dot" />
                        </div>
                        <div className="music-player-tonearm" {...(player.isPlaying ? { "data-playing": "" } : {})}>
                            <div className="music-player-tonearm-pivot" />
                            <div className="music-player-tonearm-arm" />
                            <div className="music-player-tonearm-joint" />
                            <div className="music-player-tonearm-head" />
                        </div>
                    </div>
                ) : (
                    <div className="mp-cover-area" onClick={() => setView("lyrics")}>
                        <div className="mp-cover" {...(player.isPlaying ? {} : { "data-paused": "" })}>
                            {track.coverUrl ? (
                                <img src={track.coverUrl} alt="" />
                            ) : (
                                <div className="mp-cover-placeholder">
                                    <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1">
                                        <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
                                    </svg>
                                </div>
                            )}
                        </div>
                        <div className="mp-lyric-peek">
                            {activeLyricText ? (
                                <>「{activeLyricText}」<span>点击查看歌词</span></>
                            ) : hasLyrics ? (
                                <span>点击查看歌词</span>
                            ) : null}
                        </div>
                    </div>
                )}
            </div>

            {/* Waveform progress */}
            <div className="mp-progress-area">
                <div
                    ref={progressRef}
                    className="mp-wave"
                    onPointerDown={handleProgressDown}
                    onPointerMove={handleProgressMove}
                    onPointerUp={handleProgressUp}
                    onPointerCancel={handleProgressUp}
                >
                    {waveBars.map((h, i) => {
                        const lit = (i + 0.5) / WAVE_BAR_COUNT <= progress;
                        const head = Math.abs((i + 0.5) / WAVE_BAR_COUNT - progress) < 0.5 / WAVE_BAR_COUNT;
                        return <i key={i} style={{ height: `${h}px` }} {...(head ? { "data-head": "" } : lit ? { "data-lit": "" } : {})} />;
                    })}
                </div>
                <div className="mp-times">
                    <span>{formatTime(currentTime)}</span>
                    <span>{formatTime(player.duration)}</span>
                </div>
            </div>

            {/* Controls */}
            <div className="mp-controls">
                <button className="music-player-ctrl-btn mp-ctrl-side" onClick={cyclePlayMode} title={modeInfo.label}>
                    <svg width="20" height="20" viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: modeInfo.svg }} />
                </button>
                <button className="music-player-ctrl-btn mp-ctrl" onClick={handlePrev}>
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                    </svg>
                </button>
                <button className="music-player-ctrl-btn mp-ctrl-play" onClick={player.togglePlay}>
                    {player.isPlaying ? (
                        <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M6 4h4v16H6zm8 0h4v16h-4z" />
                        </svg>
                    ) : (
                        <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M8 5v14l11-7z" />
                        </svg>
                    )}
                </button>
                <button className="music-player-ctrl-btn mp-ctrl" onClick={handleNext}>
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M6 18l8.5-6L6 6v12zm8.5 0h2V6h-2v12z" />
                    </svg>
                </button>
                <button
                    className="music-player-ctrl-btn mp-ctrl-side"
                    onClick={() => setShowQueue(true)}
                    disabled={player.queue.length === 0}
                    title="播放列表"
                >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                        <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
                    </svg>
                </button>
            </div>

            {/* Social row: like / comments / share */}
            <div className="mp-social">{track.translatedLyrics&&<button className="mp-social-btn" onClick={()=>setShowChinese(v=>!v)} aria-pressed={showChinese}><span>译</span><span>{showChinese?"双语":"原文"}</span></button>}
                <button aria-pressed={liked} className="mp-social-btn" {...(liked ? { "data-liked": "" } : {})} onClick={handleLike}>
                    {liked ? (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" stroke="none">
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                        </svg>
                    ) : (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                        </svg>
                    )}
                    <span>喜欢</span>
                </button>
                <button
                    className="mp-social-btn"
                    onClick={() => {
                        if (!isNeteaseTrack&&!qqMid) { showMusicToast(track.source==="qq"?"QQ 音乐接口暂不支持评论":"本地歌曲暂无评论区"); return; }
                        setShowComments(true);
                    }}
                >
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path d="M21 12a8.5 8.5 0 0 1-12.4 7.6L4 21l1.5-4.3A8.5 8.5 0 1 1 21 12z" />
                    </svg>
                    <span>评论</span>
                </button>
                <button className="mp-social-btn" onClick={openShare}>
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                    </svg>
                    <span>分享</span>
                </button>
            </div>

            {showShareSheet && <MusicShareSheet track={track} onClose={() => setShowShareSheet(false)} onShared={name => showMusicToast(`已分享给 ${name}`)} />}

            {/* Queue drawer */}
            {showQueue && (
                <div className="music-queue-overlay" onClick={() => setShowQueue(false)}>
                    <div className="music-queue-drawer" onClick={e => e.stopPropagation()}>
                        <div className="music-queue-header">
                            <span>播放列表</span>
                            <span className="music-queue-count">{player.queue.length}首</span>
                            <button className="music-playlist-picker-close" onClick={() => setShowQueue(false)}>
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                            </button>
                        </div>
                        <div className="music-queue-list">
                            {player.queue.map((t, idx) => {
                                const isCurrent = t.id === track.id;
                                return (
                                    <div
                                        key={t.id}
                                        className="music-queue-item"
                                        role="button"
                                        tabIndex={0}
                                        {...(isCurrent ? { "data-current": "" } : {})}
                                        onClick={() => { void handleSwitchToTrack(t); }}
                                    >
                                        <span className="music-queue-item-idx">{idx + 1}</span>
                                        <div className="music-queue-item-info">
                                            <div className="music-queue-item-title">{t.title}</div>
                                            <div className="music-queue-item-artist">{t.artist}</div>
                                        </div>
                                        {isCurrent && player.isPlaying && (
                                            <div className="music-wave music-queue-wave">{[0, 1, 2].map(i => <span key={i} className="music-wave-bar" style={{ animationDelay: `${i * 0.15}s` }} />)}</div>
                                        )}
                                        {!isCurrent && (
                                            <button
                                                className="music-queue-item-del"
                                                onClick={e => { e.stopPropagation(); player.removeFromQueue(t.id); }}
                                            >
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            {/* Comments overlay */}
            {showComments && (neteaseId > 0||qqMid) && (
                <MusicCommentsPage
                    songId={neteaseId}
                    qqMid={qqMid}
                    qqNumericId={track.qqExtra?.numericId}
                    title={track.title}
                    artist={track.artist}
                    coverUrl={track.coverUrl}
                    onClose={() => setShowComments(false)}
                />
            )}

            {/* Artist overlay */}
            {artistView && (
                <MusicArtistPage
                    artistId={artistView.id}
                    artistName={artistView.name}
                    onClose={() => setArtistView(null)}
                />
            )}

            {/* Add result toast */}

        </div>
    );
}
