import {recordYtbFanRelations} from "./ytb-fan-context";
import { ytbRecognizes } from "./ytb-policy";
import { activeWorldline, removeLiveWorldEvent } from "./worldline-storage";
import { queueNativeMemoryUpdate } from "./native-memory-update";
import { revokeMemorySources } from "./memory-event-meta";
import { kvGet, kvSet, registerKvMigration } from "./kv-db";

export type YtbMember = {id:string;personId:string;kind:"character"|"npc"|"local";name:string;persona?:string;style?:string;disclosure:"none"|"partial"|"full";publicInfo?:string};
export type YtbPresence = YtbMember & {joinedAt:number;leftAt?:number};
export type YtbDistribution = {companyPercent:number;mode:"fixed"|"attending";weights:Record<string,number>};
export type YtbAllocation = {id:string;kind:"character"|"local"|"company";personId:string;amount:number;withdrawnAt?:number};
export type YtbChannel = {
  fanRelations?: Record<string,import("./ytb-history").YtbFanInteraction[]>; history?: import("./ytb-history").YtbHistory; id: string; ownerId: string; ownerType: "user" | "character" | "npc" | "group";
  members?:YtbMember[]; distribution?:YtbDistribution;
  name: string; handle: string; avatar: string; banner: string; description: string;
  style: string; publicInfo?: string; publicIdentityName?: string; audienceStyle?: string; allowAutoLive?: boolean; settlementCurrency?: string; chineseProxyInput?: boolean; disclosure: "none" | "partial" | "full"; subscribers: number; videos: number;
  subscribed: boolean; community: boolean; totalViews?: number; totalNewSubscribers?: number; disclosedTo?: string[]; disclosedAccounts?: string[]; mutualAccounts?: string[]; knownAccounts?: string[]; identityResetAt?: Record<string,number>; profileGenerated?: boolean;
};
export type YtbLine = { id: string; kind: "speech" | "action"; original: string; translated: string; at: number; identitySnapshot?: Record<string, Record<string, boolean>>; speakerId?: string; speakerName?:string; speakerCharacterId?:string; replyTo?: string[] };
export type YtbComment = { id: string; name: string; original: string; translated: string; at: number; tip?: { amount: number; currency: string; settledAmount?: number; settledCurrency?: string; rate?: number }; contributorId?: string; entryNotice?:boolean; channelId?: string; characterId?: string; identitySnapshot?: Record<string, Record<string, boolean>>; readBy?: Record<string, boolean> };
export type YtbCall = { id: string; channelId?: string; name: string; avatar: string; at: number; contributorId?: string; status: "waiting" | "connected" | "ended" };
export type YtbMemorySummary = { fingerprint: string; content: string; at: number; syncedContent?: string; syncedFingerprint?: string; draftOnly?: boolean };
export type YtbVisit = { enteredAt: number; leftAt?: number; replay?: boolean; identities: Record<string, boolean> };
export type YtbStream = {
  fanVisits?:Record<string,number>; scEnabled?: boolean; id: string; channelId: string; title: string; titleTranslated?: string; theme: string; cover: string;
  startedAt: number; endedAt?: number; endAt?: number; settlementCurrency?: string; worldId?:string; scheduleId?:string; generatedThrough?:number; entryNotices?:string[]; participants?:YtbPresence[]; groupRoster?:YtbMember[]; distribution?:YtbDistribution; visitHistory?:Record<string,YtbVisit[]>; status: "live" | "ended";
  saved?: boolean; summaryDismissed?: boolean; savedAt?: number; pendingShares?: string[];
  viewers: number; totalViewers: number; peakViewers: number; newSubscribers: number;
  lines: YtbLine[]; comments: YtbComment[]; calls: YtbCall[]; pendingTips?: YtbComment[];
  watchedBy: string[]; watchedAt?: Record<string, number>; leftBy: string[]; linkedDealId?: string; lastRoundAt?: number; visits?: Record<string, YtbVisit>; memorySummaries?: Record<string, YtbMemorySummary>;
};
export type YtbDeal = { id: string; channelId: string; brand: string; title: string; product: string; brief: string; amount: number; currency: string; status: "pending" | "active" | "completed" | "declined" };
export type YtbMessage = { identitySnapshot?: Record<string, Record<string, boolean>>; videoId?:string; videoSnapshot?:import("./ytb-video-storage").VideoSnapshot; id: string; senderId: string; name: string; avatar: string; original: string; translated: string; at: number; replayId?: string; readBy?: Record<string, boolean>; replyTo?: string[]; quote?: { id: string; name: string; original: string; translated: string } };
export type YtbThread = { hiddenFromList?: boolean; id: string; userChannelId: string; peerChannelId: string; messages: YtbMessage[]; memorySummaries?: Record<string, YtbMemorySummary> };
export type YtbGroup = { id: string; channelId: string; userChannelId: string; name: string; avatar: string; members: number; joined: boolean; messages: YtbMessage[]; memorySummaries?: Record<string, YtbMemorySummary> };
export type YtbFanNote = YtbMessage & { channelId: string };
export type YtbEarning = { id: string; channelId: string; kind: "tip" | "business"; amount: number; currency: string; originalAmount: number; originalCurrency: string; rate: number; at: number; withdrawnAt?: number; streamId?: string; contributorId?: string; contributorName?: string; allocations?:YtbAllocation[] };
export type YtbState = { channels: YtbChannel[]; streams: YtbStream[]; deals: YtbDeal[]; threads: YtbThread[]; groups: YtbGroup[]; notes: YtbFanNote[]; earnings: YtbEarning[]; fanAvatarUrls: string[]; backgroundId: string | null };

export const YTB_STRANGER_AVATAR = "/npc-default-avatar.png";

const KEY = "ai_phone_ytb_v1";
registerKvMigration(KEY);
export const YTB_UPDATED = "ytb-updated";
export const ytbId = () => `ytb_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
export const emptyYtbState = (): YtbState => ({ channels: [], streams: [], deals: [], threads: [], groups: [], notes: [], earnings: [], fanAvatarUrls: [], backgroundId: null });
export function loadYtbState(): YtbState {
  try {
    const value = JSON.parse(kvGet(KEY) || "null") as Partial<YtbState> | null;
    if (!value) return emptyYtbState();
    const next = { ...emptyYtbState(), ...value };
    for (const key of ["channels", "streams", "deals", "threads", "groups", "notes", "earnings", "fanAvatarUrls"] as const) if (!Array.isArray(next[key])) (next as unknown as Record<string, unknown>)[key] = [];
    next.streams = next.streams.map(s => ({ ...s, watchedBy: s.watchedBy || [], leftBy: s.leftBy || [], calls: s.calls || [], totalViewers: s.totalViewers ?? s.viewers, peakViewers: s.peakViewers ?? s.viewers, newSubscribers: s.newSubscribers || 0, lines: s.lines || [], comments: s.comments || [], saved: s.saved === true }));
    const legacy = value as Partial<YtbState> & { dms?: Array<{ id: string; channelId: string; name: string; body: string; at: number }> };
    if (!next.threads.length && legacy.dms?.length) for (const dm of legacy.dms) {
      const peer = makeYtbChannel(dm.id, "npc", dm.name); peer.id = `legacy:${dm.id}`;
      next.channels.push(peer);
      next.threads.push({ id: dm.id, userChannelId: dm.channelId, peerChannelId: peer.id, messages: [{ id: dm.id, senderId: peer.id, name: peer.name, avatar: "", original: dm.body, translated: dm.body, at: dm.at }] });
    }
    next.channels = next.channels.map(c => c.ownerType === "npc" ? { ...c, avatar: YTB_STRANGER_AVATAR } : c);
    next.threads = next.threads.map(t => ({ ...t, messages: t.messages.map(m => next.channels.some(c => c.id === m.senderId && c.ownerType === "npc") ? { ...m, avatar: YTB_STRANGER_AVATAR } : m) }));
    next.notes = next.notes.map(n => ({ ...n, avatar: YTB_STRANGER_AVATAR }));
    next.groups = next.groups.map(g => ({ ...g, messages: g.messages.map(m => !next.channels.some(c => c.id === m.senderId) ? { ...m, avatar: YTB_STRANGER_AVATAR } : m) }));
    next.streams = next.streams.map(s => ({ ...s, calls: s.calls.map(c => !c.channelId ? { ...c, avatar: YTB_STRANGER_AVATAR } : c) }));
    next.deals = next.deals.filter(d => d.status !== "declined");
    return next;
  } catch { return emptyYtbState(); }
}
export function saveYtbState(state: YtbState) {
  const knows=ytbRecognizes;
  const identities=Object.fromEntries(state.channels.map(v=>[v.id,Object.fromEntries(state.channels.map(c=>[c.id,knows(c,v)]))]));
  const old=loadYtbState();const oldItems=old.streams.flatMap(s=>[...s.lines,...s.comments]);const existing=new Set(oldItems.map(i=>i.id));
  state={...state,streams:state.streams.map(s=>({...s,worldId:s.worldId??old.streams.find(l=>l.id===s.id)?.worldId??(!old.streams.some(l=>l.id===s.id)?activeWorldline()?.id:undefined),lines:s.lines.map(l=>l.identitySnapshot?l:{...l,identitySnapshot:existing.has(l.id)?oldItems.find(i=>i.id===l.id)?.identitySnapshot:identities}),comments:s.comments.map(c=>c.identitySnapshot?c:{...c,identitySnapshot:existing.has(c.id)?oldItems.find(i=>i.id===c.id)?.identitySnapshot:identities})}))};
  const stamp=(messages:YtbMessage[],prior:YtbMessage[])=>messages.map(m=>m.identitySnapshot?m:{...m,identitySnapshot:prior.some(p=>p.id===m.id)?prior.find(p=>p.id===m.id)?.identitySnapshot:identities});
  state={...state,threads:state.threads.map(t=>{const prior=old.threads.find(p=>p.id===t.id);return {...t,hiddenFromList:t.messages.some(m=>!prior?.messages.some(p=>p.id===m.id))?false:t.hiddenFromList,messages:stamp(t.messages,prior?.messages||[])};}),groups:state.groups.map(g=>({...g,messages:stamp(g.messages,old.groups.find(p=>p.id===g.id)?.messages||[])}))};
  state=recordYtbFanRelations(state);
  kvSet(KEY, JSON.stringify(state));
  for (const live of state.streams) if (live.status === "ended" && live.saved && !old.streams.find(p => p.id === live.id)?.saved) {
    const channels = new Set([live.channelId, ...Object.keys(live.visits || {}), ...live.lines.map(l => l.speakerId).filter((id): id is string => !!id)]);
    queueNativeMemoryUpdate([...new Set([...state.channels.filter(c => channels.has(c.id) && c.ownerType === "character").map(c => c.ownerId),...(live.participants||[]).filter(p=>p.kind==="character").map(p=>p.personId)])], "ytb");
  }
  for (const item of [...state.threads,...state.groups]) {
    const previous = [...old.threads,...old.groups].find(p => p.id === item.id);
    if (item.messages.some(m => !previous?.messages.some(p => p.id === m.id))) {
      const channelId = "peerChannelId" in item ? item.peerChannelId : item.channelId;
      const owner = state.channels.find(c => c.id === channelId && c.ownerType === "character");
      if (owner) queueNativeMemoryUpdate([owner.ownerId], "ytb");
    }
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(YTB_UPDATED));
}
export function makeYtbChannel(ownerId: string, ownerType: YtbChannel["ownerType"], name: string, avatar = ""): YtbChannel {
  return { id: `${ownerType}:${ownerId}`, ownerId, ownerType, name, handle: `@${ownerId.replace(/[^a-z0-9]/gi, "").slice(-14) || "channel"}`, avatar: avatar || (ownerType === "npc" ? YTB_STRANGER_AVATAR : ""), banner: "", description: "", style: "", disclosure: ownerType === "npc" ? "none" : "partial", subscribers: 0, videos: 0, subscribed: ownerType !== "npc", community: false, totalViews: 0, totalNewSubscribers: 0 };
}

export function saveYtbRecording(state: YtbState, id: string, now = Date.now()): YtbState {
  const live = state.streams.find(s => s.id === id);
  if (!live || live.status !== "ended" || live.saved) return state;
  return { ...state,
    streams: state.streams.map(s => s.id === id ? { ...s, saved: true, savedAt: now, summaryDismissed: true } : s),
    channels: state.channels.map(c => c.id === live.channelId ? { ...c, videos: c.videos + 1 } : c),
  };
}
export function discardYtbRecording(state: YtbState, id: string): YtbState {
  return { ...state, streams: state.streams.map(s => s.id === id && s.status === "ended" && !s.saved ? { ...s, summaryDismissed: true, lines: [], comments: [], calls: [], pendingTips: [], participants:[], groupRoster:[], visitHistory:{}, visits: {}, watchedBy: [], leftBy: [], memorySummaries: {} } : s) };
}

/** Browsing a stranger is temporary; only followed NPCs are reusable cast candidates. */
export function ytbNpcMemberCandidates(state: YtbState): YtbChannel[] {
  return state.channels.filter(channel => channel.ownerType === "npc" && channel.subscribed === true);
}

export function ytbShowsEndSummary(state: YtbState, live: YtbStream): boolean {
  const channel = state.channels.find(channel => channel.id === live.channelId);
  return !!channel && channel.ownerType !== "npc";
}

/** Replace transient discovery batches, retaining explicitly saved/used records and current playback. */
export function pruneTransientYtbChannels(state: YtbState, keepChannelIds: string[] = []): YtbState {
  const keep = new Set(keepChannelIds);
  const background = state.streams.find(live => live.id === state.backgroundId);
  if (background) keep.add(background.channelId);
  const transient = new Set(state.channels.filter(channel => {
    if (channel.ownerType !== "npc" || channel.subscribed || keep.has(channel.id)) return false;
    if (state.channels.some(other => other.members?.some(member => member.kind === "npc" && member.personId === channel.ownerId))) return false;
    if (state.threads.some(thread => (thread.peerChannelId === channel.id || thread.userChannelId === channel.id) && thread.messages.length)) return false;
    if (state.groups.some(group => group.channelId === channel.id && group.joined)) return false;
    if (state.streams.some(live => live.saved && (live.channelId === channel.id || live.lines.some(line => line.speakerId === channel.id) || live.calls.some(call => call.channelId === channel.id)))) return false;
    if (state.streams.some(live => live.status === "live" && (live.calls.some(call => call.channelId === channel.id && call.status !== "ended") || live.participants?.some(member => member.kind === "npc" && member.personId === channel.ownerId && member.leftAt === undefined)))) return false;
    return true;
  }).map(channel => channel.id));
  if (!transient.size) return state;
  return { ...state, channels: state.channels.filter(channel => !transient.has(channel.id)),
    streams: state.streams.filter(live => !transient.has(live.channelId)),
    threads: state.threads.filter(thread => !transient.has(thread.peerChannelId) && !transient.has(thread.userChannelId)),
    groups: state.groups.filter(group => !transient.has(group.channelId)),
    notes: state.notes.filter(note => !transient.has(note.channelId)),
    deals: state.deals.filter(deal => !transient.has(deal.channelId)) };
}
export function deleteYtbRecording(state: YtbState, id: string): YtbState {
  const live = state.streams.find(s => s.id === id && s.saved);
  if (!live) return state;
  removeLiveWorldEvent("ytb",id);
  // Direct live projections disappear with the replay; already derived long-term summaries remain.
  return { ...state, streams: state.streams.filter(s => s.id !== id),
    threads: state.threads,
    channels: state.channels.map(c => c.id === live.channelId ? { ...c, videos: Math.max(0, c.videos - 1) } : c),
  };
}

/** Remove participation and related content without deleting the character or settled wallet history. */
export function deleteYtbChannel(state:YtbState,id:string):YtbState {
 const streamIds=new Set(state.streams.filter(s=>s.channelId===id).map(s=>s.id));
 for(const liveId of streamIds)removeLiveWorldEvent("ytb",liveId);
 const threadIds=state.threads.filter(t=>t.peerChannelId===id||t.userChannelId===id).map(t=>t.id);
 const groupIds=state.groups.filter(g=>g.channelId===id||g.userChannelId===id).map(g=>g.id);
 revokeMemorySources([...threadIds,...groupIds].map(i=>`ytb:${i}`));
 return {...state, channels:state.channels.filter(c=>c.id!==id),streams:state.streams.filter(s=>!streamIds.has(s.id)).map(s=>({...s,watchedBy:s.watchedBy.filter(i=>i!==id),leftBy:s.leftBy.filter(i=>i!==id),calls:s.calls.filter(c=>c.channelId!==id)})),deals:state.deals.filter(d=>d.channelId!==id),threads:state.threads.filter(t=>!threadIds.includes(t.id)),groups:state.groups.filter(g=>!groupIds.includes(g.id)),notes:state.notes.filter(n=>n.channelId!==id),earnings:state.earnings,backgroundId:streamIds.has(state.backgroundId||"")?null:state.backgroundId};
}

