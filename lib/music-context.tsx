// lib/music-context.tsx — Global music playback state & <audio> management
"use client";

import { createContext, useContext, useState, useRef, useCallback, useEffect, useMemo, type ReactNode } from "react";
import type { MusicTrack } from "./music-storage";
import { getAudioBlob, markTrackPlayed, updateTrackMeta } from "./music-storage";
import {musicSource,resolveQQTrack,qqPlayInfo,qqLyrics,loadMusicSource} from "./qq-music-service";
import {recordPhoneMusic} from "./music-phone-collection";
import { findPlayableMatch, type PlayableMusicMatch, getNeteaseLyricsInfo, getNeteasePlayInfo, getNeteaseSongDetail } from "./music-service";
import { kvGet, kvSet, registerKvMigration } from "./kv-db";
import { registerMusicControlBridge } from "./music-control-bridge";
import { syncSharedMusicPosition } from "./chat-storage";
import { consumeListenTrackActor, recordListenTrack } from "./together-listening";

// ── Types ──

export type PlayMode = "sequence" | "repeat-all" | "shuffle" | "repeat-one";

export type MusicState = {
    currentTrack: MusicTrack | null;
    isPlaying: boolean;
    currentTime: number;
    duration: number;
    playMode: PlayMode;
    queue: MusicTrack[];
    volume: number;
    showFullPlayer: boolean;
    floatDismissed: boolean;
};

export type MusicActions = {
    playTrack: (track: MusicTrack) => void;
    playUrl: (url: string, track: MusicTrack) => void; // play from URL (online streams)
    pause: () => void;
    resume: () => void;
    togglePlay: () => void;
    next: () => void;
    prev: () => void;
    seek: (time: number) => void;
    setPlayMode: (mode: PlayMode) => void;
    setQueue: (tracks: MusicTrack[], selectedId?: string) => void;
    removeFromQueue: (trackId: string) => void;
    setVolume: (vol: number) => void;
    setTrackLiked: (trackId: string, liked: boolean) => void;
    stop: () => void;
    dismissFloat: () => void;
    openFullPlayer: () => void;
    closeFullPlayer: () => void;
};

type MusicContextValue = MusicState & MusicActions;
export type MusicControlsValue = Omit<MusicContextValue, "currentTime">;

const MusicContext = createContext<MusicContextValue | null>(null);
const MusicControlsContext = createContext<MusicControlsValue | null>(null);

export function useMusicPlayer(): MusicContextValue {
    const ctx = useContext(MusicContext);
    if (!ctx) throw new Error("useMusicPlayer must be used within <MusicProvider>");
    return ctx;
}

// Optional: use in components that may render outside provider
export function useMusicPlayerOptional(): MusicContextValue | null {
    return useContext(MusicContext);
}

export function useMusicControls(): MusicControlsValue {
    const ctx = useContext(MusicControlsContext);
    if (!ctx) throw new Error("useMusicControls must be used within <MusicProvider>");
    return ctx;
}

export function useMusicControlsOptional(): MusicControlsValue | null {
    return useContext(MusicControlsContext);
}

// ── Queue persistence ──

const QUEUE_STORAGE_KEY = "ai_phone_music_queue_v1";
registerKvMigration(QUEUE_STORAGE_KEY);
const QUEUE_MAX_SIZE = 200;

function loadPersistedQueue(): MusicTrack[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = kvGet(QUEUE_STORAGE_KEY);
        if (!raw) return [];
        const arr = JSON.parse(raw);
        return Array.isArray(arr) ? arr.slice(0, QUEUE_MAX_SIZE) : [];
    } catch { return []; }
}

function persistQueue(q: MusicTrack[]): void {
    try { kvSet(QUEUE_STORAGE_KEY, JSON.stringify(q.slice(0, QUEUE_MAX_SIZE))); } catch { /* ignore */ }
}

// ── Provider ──

export function MusicProvider({ children }: { children: ReactNode }) {
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const blobUrlRef = useRef<string | null>(null);
    const sharedSingleRef = useRef(false);
    const recordedTrackRef=useRef("");
    const activeTrackRef = useRef<MusicTrack | null>(null);
    const requestRef = useRef(0);
    const resolveRequestRef = useRef(0);
    const lastSavedRef = useRef(0);
    const pendingSeekRef = useRef<{trackId:string;time:number} | null>(null);
    const flushCardProgress = useCallback(() => {
        const audio=audioRef.current,track=activeTrackRef.current;
        if(audio && track) syncSharedMusicPosition(track.id,audio.currentTime,Number.isFinite(audio.duration)?audio.duration:track.duration);
    },[]);


    const [currentTrack, setCurrentTrack] = useState<MusicTrack | null>(null);
    useEffect(() => { if (currentTrack) recordListenTrack(currentTrack, consumeListenTrackActor()); }, [currentTrack?.id]);
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [playMode, setPlayMode] = useState<PlayMode>("sequence");
    const [queue, setQueueRaw] = useState<MusicTrack[]>(() => loadPersistedQueue());
    const [volume, setVolumeState] = useState(0.8);
    const [showFullPlayer, setShowFullPlayer] = useState(false);
    const [floatDismissed, setFloatDismissed] = useState(false);

    // Persist queue on change.
    useEffect(() => {
        persistQueue(queue);
    }, [queue]);

    /** Wrapped setQueue with max size enforcement */
    const setQueue = useCallback((tracks: MusicTrack[], selectedId?: string) => {
        const index = selectedId ? tracks.findIndex(t => t.id === selectedId) : -1;
        const start = index >= QUEUE_MAX_SIZE ? Math.min(index, Math.max(0, tracks.length - QUEUE_MAX_SIZE)) : 0;
        setQueueRaw(tracks.slice(start, start + QUEUE_MAX_SIZE));
    }, []);

    // Initialize audio element once
    useEffect(() => {
        const audio = new Audio();
        audio.volume = 0.8;
        audioRef.current = audio;

        audio.addEventListener("timeupdate", () => {
            setCurrentTime(audio.currentTime);
            if(Date.now()-lastSavedRef.current>4000){lastSavedRef.current=Date.now();flushCardProgress();}
        });
        audio.addEventListener("loadedmetadata", () => {
            setDuration(audio.duration || 0);
            const pending=pendingSeekRef.current;
            if(pending && activeTrackRef.current?.id===pending.trackId){audio.currentTime=Math.min(pending.time,audio.duration || pending.time);setCurrentTime(audio.currentTime);pendingSeekRef.current=null;}
        });
        audio.addEventListener("ended", () => {
            handleTrackEnd();
        });
        audio.addEventListener("pause", () => {setIsPlaying(false);flushCardProgress();});
        window.addEventListener("pagehide",flushCardProgress);
        audio.addEventListener("play", () => setIsPlaying(true));
        audio.addEventListener("playing",()=>{const track=activeTrackRef.current;if(track)window.dispatchEvent(new CustomEvent("music-playback-started",{detail:track.id}));if(track&&recordedTrackRef.current!==track.id){recordedTrackRef.current=track.id;recordPhoneMusic(track);}});
        audio.addEventListener("error",()=>{setIsPlaying(false);window.dispatchEvent(new CustomEvent('music-playback-error',{detail:'音频加载失败，请检查当前平台登录、播放链接或网络'}));});

        return () => {
            ++requestRef.current; ++resolveRequestRef.current;
            flushCardProgress();
            audioRef.current=null;
            window.removeEventListener("pagehide",flushCardProgress);
            audio.pause();
            audio.src = "";
            if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleTrackEnd = useCallback(() => {
        if (sharedSingleRef.current) { setIsPlaying(false); flushCardProgress(); return; }
        setCurrentTrack(prev => {
            setQueueRaw(q => {
                if (q.length === 0) return q;

                // Find current index
                const idx = prev ? q.findIndex(t => t.id === prev.id) : -1;

                let nextTrack: MusicTrack | null = null;
                // Read playMode from DOM to avoid stale closure
                const mode = playModeRef.current;

                if (mode === "repeat-one") {
                    nextTrack = prev;
                } else if (mode === "shuffle") {
                    const randomIdx = Math.floor(Math.random() * q.length);
                    nextTrack = q[randomIdx];
                } else {
                    // sequence
                    const nextIdx = idx + 1;
                    if (nextIdx < q.length) nextTrack = q[nextIdx];
                    else if(mode === "repeat-all") nextTrack = q[0];
                    else setIsPlaying(false);
                }

                if (nextTrack) {
                    // Defer to avoid state conflicts
                    setTimeout(() => loadAndPlay(nextTrack!), 0);
                }
                return q;
            });
            return prev;
        });
    }, []);

    const playModeRef = useRef(playMode);
    useEffect(() => { playModeRef.current = playMode; }, [playMode]);

    const cleanupBlobUrl = useCallback(() => {
        if (blobUrlRef.current) {
            URL.revokeObjectURL(blobUrlRef.current);
            blobUrlRef.current = null;
        }
    }, []);

    const loadAndPlay = useCallback(async (track: MusicTrack, options?: {single?:boolean;startAt?:number}) => {
        const audio = audioRef.current;
        if (!audio) return;

        ++resolveRequestRef.current;
        const request=++requestRef.current;
        flushCardProgress();
        audio.pause();
        cleanupBlobUrl();

        activeTrackRef.current=null;
        recordedTrackRef.current='';
        if(musicSource(track)==='qq'){
            try{const resolved=await resolveQQTrack(track);if(request!==requestRef.current)return;audio.src=resolved.url;track=resolved.track;if(resolved.reason)window.dispatchEvent(new CustomEvent('music-playback-error',{detail:resolved.reason}));}
            catch(error){if(request===requestRef.current)window.dispatchEvent(new CustomEvent('music-playback-error',{detail:error instanceof Error?error.message:String(error)}));return;}
        } else if (track.id.startsWith("netease_")) {
            const nid = parseInt(track.id.replace("netease_", ""), 10);
            const [info,lyric]=await Promise.all([getNeteasePlayInfo(nid),track.lyrics&&track.translatedLyrics!==undefined?Promise.resolve({lyrics:track.lyrics,translatedLyrics:track.translatedLyrics}):getNeteaseLyricsInfo(nid)]);
            if(request!==requestRef.current)return;
            if(!info.url){window.dispatchEvent(new CustomEvent('music-playback-error',{detail:info.reason||'网易云没有返回播放链接'}));return;}
            audio.src=info.url;track={...track,...lyric,preview:info.trial};if(info.trial)window.dispatchEvent(new CustomEvent('music-playback-error',{detail:info.reason||'当前播放试听片段'}));
        } else {
            // Local tracks: load blob from IndexedDB
            const blob = await getAudioBlob(track.id);
            if (!blob || request!==requestRef.current) return;
            const url = URL.createObjectURL(blob);
            blobUrlRef.current = url;
            audio.src = url;
            const playedAt = new Date().toISOString();
            void markTrackPlayed(track.id, playedAt).catch(() => undefined);
            track = { ...track, lastPlayedAt: playedAt };
        }

        activeTrackRef.current=track;
        sharedSingleRef.current=options?.single===true;
        pendingSeekRef.current=options?.startAt ? {trackId:track.id,time:options.startAt} : null;
        setCurrentTrack(track);
        setDuration(track.duration || 0);
        setCurrentTime(options?.startAt ? Math.max(0, Math.min(options.startAt, track.duration || options.startAt)) : 0);

        try {
            if(options?.startAt && audio.readyState>0){audio.currentTime=Math.min(options.startAt,audio.duration||options.startAt);pendingSeekRef.current=null;}
            await audio.play();
        } catch {
            if(request===requestRef.current)window.dispatchEvent(new CustomEvent('music-playback-error',{detail:'播放未能开始，请点击重试并检查音频或浏览器播放权限'}));
        }
    }, [cleanupBlobUrl,flushCardProgress]);

    const playTrack = useCallback((track: MusicTrack) => {
        setFloatDismissed(false);
        loadAndPlay(track);
    }, [loadAndPlay]);

    /** Play from a direct URL (for online streaming) */
    const playUrl = useCallback((url: string, track: MusicTrack, options?: {single?:boolean;startAt?:number}) => {
        const audio = audioRef.current;
        if (!audio) return;
        setFloatDismissed(false);
        ++requestRef.current;
        ++resolveRequestRef.current;
        flushCardProgress();
        audio.pause();
        cleanupBlobUrl();
        audio.src = url;
        recordedTrackRef.current="";
        activeTrackRef.current=track;
        sharedSingleRef.current=options?.single===true;
        pendingSeekRef.current=options?.startAt ? {trackId:track.id,time:options.startAt} : null;
        setCurrentTrack(track);
        setDuration(track.duration || 0);
        setCurrentTime(options?.startAt ? Math.max(0, Math.min(options.startAt, track.duration || options.startAt)) : 0);
        if(options?.startAt && audio.readyState>0){audio.currentTime=Math.min(options.startAt,audio.duration||options.startAt);pendingSeekRef.current=null;}
        const playbackRequest=requestRef.current;
        audio.play().catch(() => {if(playbackRequest===requestRef.current)window.dispatchEvent(new CustomEvent('music-playback-error',{detail:'播放未能开始，请点击重试并检查音频或浏览器播放权限'}));});
    }, [cleanupBlobUrl,flushCardProgress]);

    const pause = useCallback(() => {
        audioRef.current?.pause();
    }, []);

    const resume = useCallback(() => {
        audioRef.current?.play().catch(() => {});
    }, []);

    const togglePlay = useCallback(() => {
        const audio = audioRef.current;
        if (!audio) return;
        if (audio.paused) audio.play().catch(() => {});
        else audio.pause();
    }, []);

    const next = useCallback(() => {
        if (queue.length === 0 || !currentTrack) return;
        const idx = queue.findIndex(t => t.id === currentTrack.id);
        let nextIdx: number;
        if (playMode === "shuffle") {
            nextIdx = Math.floor(Math.random() * queue.length);
        } else {
            nextIdx = (idx + 1) % queue.length;
        }
        loadAndPlay(queue[nextIdx]);
    }, [queue, currentTrack, playMode, loadAndPlay]);

    const prev = useCallback(() => {
        if (queue.length === 0 || !currentTrack) return;
        const audio = audioRef.current;
        // If more than 3s into the song, restart it
        if (audio && audio.currentTime > 3) {
            audio.currentTime = 0;
            return;
        }
        const idx = queue.findIndex(t => t.id === currentTrack.id);
        let prevIdx: number;
        if (playMode === "shuffle") {
            prevIdx = Math.floor(Math.random() * queue.length);
        } else {
            prevIdx = (idx - 1 + queue.length) % queue.length;
        }
        loadAndPlay(queue[prevIdx]);
    }, [queue, currentTrack, playMode, loadAndPlay]);

    const seek = useCallback((time: number) => {
        const audio = audioRef.current;
        const maxDuration = Number.isFinite(audio?.duration) && audio!.duration > 0
            ? audio!.duration
            : (activeTrackRef.current?.duration || duration);
        const clamped = Math.max(0, Math.min(time, maxDuration > 0 ? maxDuration : time));
        setCurrentTime(clamped);
        if (audio) {
            if(audio.readyState===0 && activeTrackRef.current) pendingSeekRef.current={trackId:activeTrackRef.current.id,time:clamped};
            else audio.currentTime=clamped;
            if(activeTrackRef.current) syncSharedMusicPosition(activeTrackRef.current.id,clamped,maxDuration);
        }
    }, [duration]);

    const setVolume = useCallback((vol: number) => {
        const clamped = Math.max(0, Math.min(1, vol));
        setVolumeState(clamped);
        if (audioRef.current) audioRef.current.volume = clamped;
    }, []);

    const setTrackLiked = useCallback((trackId: string, liked: boolean) => {
        setCurrentTrack(prev => prev?.id === trackId ? { ...prev, liked } : prev);
        setQueueRaw(prev => prev.map(item => item.id === trackId ? { ...item, liked } : item));
        if (!/^(netease_|qq_)/.test(trackId)) void updateTrackMeta(trackId, { liked });
    }, []);

    const stop = useCallback(() => {
        ++requestRef.current; ++resolveRequestRef.current;
        flushCardProgress();
        const audio = audioRef.current;
        if (audio) {
            audio.pause();
            audio.currentTime = 0;
        }
        cleanupBlobUrl();
        sharedSingleRef.current=false;
        activeTrackRef.current=null;
        pendingSeekRef.current=null;
        setCurrentTrack(null);
        setIsPlaying(false);
        setCurrentTime(0);
        setDuration(0);
        setShowFullPlayer(false);
    }, [cleanupBlobUrl,flushCardProgress]);

    const removeFromQueue = useCallback((trackId: string) => {
        setQueueRaw(prev => {
            const next = prev.filter(t => t.id !== trackId);
            persistQueue(next);
            return next;
        });
    }, []);

    const dismissFloat = useCallback(() => {
        audioRef.current?.pause();
        setFloatDismissed(true);
    }, []);

    const openFullPlayer = useCallback(() => { setFloatDismissed(false); setShowFullPlayer(true); }, []);
    const closeFullPlayer = useCallback(() => setShowFullPlayer(false), []);

    const playMatched = useCallback(async (found:PlayableMusicMatch,request:number,options?:{single?:boolean;startAt?:number},expectedSource?:ReturnType<typeof loadMusicSource>):Promise<{ok:boolean;message:string;track?:MusicTrack}>=>{
        const {result,playUrl:onlineUrl,preview}=found;
        let track:MusicTrack;
        if(result.localTrack){
            if(request!==resolveRequestRef.current)return {ok:false,message:"播放请求已切换"};
            track=result.localTrack;
            await loadAndPlay(track,options);
            if(activeTrackRef.current?.id!==track.id)return {ok:false,message:"没有找到可播放的音乐"};
        }else{
            if(!onlineUrl)return {ok:false,message:"没有找到可播放的音乐"};
            if(result.qqTrack){
                const t=result.qqTrack;
                const lyrics=await qqLyrics(t.platformId||t.id.slice(3),t).catch(()=>({lyrics:t.lyrics||'',translatedLyrics:t.translatedLyrics||''}));
                track={...t,...lyrics,preview};
            }else if(result.neteaseResult){
                const r=result.neteaseResult;
                const [detail,lyrics]=await Promise.all([getNeteaseSongDetail(r.id).catch(()=>null),getNeteaseLyricsInfo(r.id)]);
                track={id:"netease_"+r.id,source:"netease",title:detail?.name||r.name,artist:detail?.artists||r.artists,duration:r.duration/1000,coverUrl:detail?.coverUrl||r.coverUrl,...lyrics,preview,liked:false,addedAt:new Date().toISOString()};
            }else return {ok:false,message:"没有找到可播放的音乐"};
            if(request!==resolveRequestRef.current||(expectedSource&&loadMusicSource()!==expectedSource))return {ok:false,message:"播放请求已切换"};
            playUrl(onlineUrl,track,options);
        }
        setQueueRaw(prev=>prev.some(t=>t.id===track.id)?prev:[track,...prev].slice(0,QUEUE_MAX_SIZE));
        return {ok:true,message:preview?"当前播放试听片段":`正在播放「${track.title}」`,track};
    },[loadAndPlay,playUrl]);

    const playResolvedTrack = useCallback(async (track: MusicTrack, options?: {single?:boolean;startAt?:number;allowFallback?:boolean}): Promise<{ ok: boolean; message: string; track?: MusicTrack }> => {
        const request=++resolveRequestRef.current;
        ++requestRef.current; // Cancel an older local/blob load as soon as a new request starts.
        const expectedSource=options?.allowFallback?loadMusicSource():undefined;
        const stale=()=>request!==resolveRequestRef.current||!!expectedSource&&loadMusicSource()!==expectedSource;
        setFloatDismissed(false);
        const fallback=async(onlyFull:boolean)=>{
            if(!options?.allowFallback||!track.title||request!==resolveRequestRef.current)return null;
            return findPlayableMatch(track.title,track.artist,{excludeId:track.id,onlyFull});
        };
        try{
            if(musicSource(track)==='qq'||track.id.startsWith("netease_")){
                const qq=musicSource(track)==='qq',nid=Number(track.id.slice(8));
                const info=await (qq?qqPlayInfo(track.platformId||track.id.slice(3),track):getNeteasePlayInfo(nid)).catch(error=>({url:"",preview:false,reason:error instanceof Error?error.message:String(error)}));
                if(stale())return {ok:false,message:"播放请求已切换"};
                const preview='trial' in info?info.trial:info.preview;
                if(!info.url||preview){
                    const alternate=await fallback(!!info.url);
                    if(stale())return {ok:false,message:"播放请求已切换"};
                    if(alternate)return playMatched(alternate,request,options,expectedSource);
                }
                if(!info.url)return {ok:false,message:info.reason||"没有找到可播放的音乐"};
                const lyrics=qq?await qqLyrics(track.platformId||track.id.slice(3),track).catch(()=>({lyrics:track.lyrics||'',translatedLyrics:track.translatedLyrics||''})):await getNeteaseLyricsInfo(nid);
                const detail=qq?null:await getNeteaseSongDetail(nid).catch(()=>null);
                if(stale())return {ok:false,message:"播放请求已切换"};
                const resolvedTrack:MusicTrack={...track,...lyrics,title:detail?.name||track.title,artist:detail?.artists||track.artist,coverUrl:detail?.coverUrl||track.coverUrl,preview};
                setQueueRaw(prev=>prev.some(t=>t.id===resolvedTrack.id)?prev:[resolvedTrack,...prev].slice(0,QUEUE_MAX_SIZE));
                playUrl(info.url,resolvedTrack,options);
                return {ok:true,message:preview?"当前播放试听片段":`正在播放「${resolvedTrack.title}」`,track:resolvedTrack};
            }
            await loadAndPlay(track,options);
            if(activeTrackRef.current?.id!==track.id)return {ok:false,message:"没有找到可播放的音乐"};
            setQueueRaw(prev=>prev.some(t=>t.id===track.id)?prev:[track,...prev].slice(0,QUEUE_MAX_SIZE));
            return {ok:true,message:`正在播放「${track.title}」`,track};
        }catch(error){return {ok:false,message:error instanceof Error?error.message:String(error)};}
    },[loadAndPlay,playUrl,playMatched]);

    const playByQuery=useCallback(async(query:string,artist?:string)=>{
        const request=++resolveRequestRef.current;
        ++requestRef.current;
        const expectedSource=loadMusicSource();
        const stale=()=>request!==resolveRequestRef.current||loadMusicSource()!==expectedSource;
        const found=await findPlayableMatch(query,artist);
        if(stale())return {ok:false,message:"播放请求已切换"};
        if(!found)return {ok:false,message:"没有找到可播放的音乐"};
        return playMatched(found,request,undefined,expectedSource);
    },[playMatched]);

    const addToQueue = useCallback(async (
        tracksToAdd: MusicTrack[],
        options?: { replace?: boolean; playFirst?: boolean },
    ): Promise<{ ok: boolean; message: string; queue: MusicTrack[] }> => {
        const cleanTracks = tracksToAdd.filter(track => track.id && track.title);
        if (cleanTracks.length === 0) return { ok: false, message: "没有可加入播放列表的歌曲", queue };

        const base = options?.replace ? [] : queue;
        const seen = new Set(base.map(track => track.id));
        const merged = [...base];
        for (const track of cleanTracks) {
            if (seen.has(track.id)) continue;
            seen.add(track.id);
            merged.push(track);
        }
        const nextQueue = merged.slice(0, QUEUE_MAX_SIZE);
        setQueueRaw(nextQueue);

        if (options?.playFirst) {
            await playResolvedTrack(cleanTracks[0]);
        }

        return {
            ok: true,
            message: options?.replace ? `已替换播放列表，共 ${cleanTracks.length} 首` : `已加入播放列表，共 ${cleanTracks.length} 首`,
            queue: nextQueue.length > 0 ? nextQueue : cleanTracks,
        };
    }, [playResolvedTrack, queue]);

    useEffect(() => {
        registerMusicControlBridge({
            getState: () => ({
                currentTrack: activeTrackRef.current,
                isPlaying: audioRef.current ? !audioRef.current.paused : isPlaying,
                currentTime: audioRef.current?.currentTime ?? currentTime,
                duration: Number.isFinite(audioRef.current?.duration) ? audioRef.current!.duration : duration,
                playMode,
                queue,
                volume,
            }),
            playTrack: playResolvedTrack,
            playByQuery,
            seek,
            setSingleTrackPlayback: () => { sharedSingleRef.current=true; },
            addToQueue,
            pause,
            resume,
            stop,
            next,
            prev,
            setPlayMode,
        });
        return () => registerMusicControlBridge(null);
    }, [
        currentTrack, isPlaying, currentTime, duration, playMode, queue, volume,
        playResolvedTrack, playByQuery, seek, addToQueue, pause, resume, stop, next, prev, setPlayMode,
    ]);

    const controlsValue = useMemo<MusicControlsValue>(() => ({
        currentTrack, isPlaying, duration, playMode, queue, volume, showFullPlayer, floatDismissed,
        playTrack, playUrl, pause, resume, togglePlay, next, prev, seek,
        setPlayMode, setQueue, removeFromQueue, setVolume, setTrackLiked, stop, dismissFloat, openFullPlayer, closeFullPlayer,
    }), [
        currentTrack, isPlaying, duration, playMode, queue, volume, showFullPlayer, floatDismissed,
        playTrack, playUrl, pause, resume, togglePlay, next, prev, seek,
        setQueue, removeFromQueue, setVolume, setTrackLiked, stop, dismissFloat, openFullPlayer, closeFullPlayer,
    ]);

    const value = useMemo<MusicContextValue>(() => ({
        ...controlsValue,
        currentTime,
    }), [controlsValue, currentTime]);

    return (
        <MusicControlsContext.Provider value={controlsValue}>
            <MusicContext.Provider value={value}>
                {children}
            </MusicContext.Provider>
        </MusicControlsContext.Provider>
    );
}

