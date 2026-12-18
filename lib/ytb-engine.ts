import { pruneSummarizedRaw } from "./memory-raw-retention";
import {ytbHostFanContext,ytbOwnFanContext} from "./ytb-fan-context";
import {ytbContributionRank} from "./ytb-runtime";
import { publicLiveContext } from "./worldline-storage";
import {contentPrompt,type ContentPromptId} from './content-prompt-settings';
import {contentLanguageRule,assertContentLanguage} from './content-language';
import { LIVE_CHINESE_PROXY_RULE } from "./live-chinese-proxy";
import {ytbVideoContext,localYtbVideoContext} from './ytb-video-context';
// Public audiences must receive only published dialogue/visible scenes; never host-private calendar or memories.
import { loadApiConfigs, loadBindingConfig, loadPresets, loadWorldBooks, loadRegexes, resolveBinding, resolveUserIdentity, loadUserIdentities } from "./settings-storage";
import { sendLLMRequest } from "./chat-engine";
import { assemblePromptPayload } from "./llm-prompt-assembler";
import { loadCharacters } from "./character-storage";
import type { Character } from "./character-types";
import { buildCharacterTimeContext } from "./character-time";
import { buildCalendarScheduleMarker } from "./calendar-storage";
import { getWeekStartIso } from "./calendar-utils";
import { publicIdentityBoundary } from "./social-identity";
import { loadMemoryConfig } from "./memory-storage";
import { retrieveMemoriesForPrompt, retrieveCoreMemoriesForPrompt } from "./memory-service";
import { formatLongTermMemories, formatCoreMemories } from "./memory-injector";
import { prepareShortTermContext } from "./short-term-assembler";
import { WALLET_CURRENCIES, exchangeWalletAmount, walletCurrency } from "./wallet-storage";
import { ytbCanVisit, ytbKnowEachOther, ytbRecognizes, ytbIdentityContext } from "./ytb-policy";
import { liveInteractionHints } from "./live-interaction-hints";
import { ytbHistoricalLeader, ytbAvailability } from "./ytb-runtime";
import { loadYtbState, YTB_STRANGER_AVATAR, ytbId, type YtbChannel, type YtbComment, type YtbLine, type YtbStream, type YtbState, type YtbCall, type YtbMessage } from "./ytb-storage";

const text = (value: unknown, max = 2000) => String(value ?? "").trim().slice(0, max);
const rows = (value: unknown): Record<string, unknown>[] => Array.isArray(value) ? value.filter(v => v && typeof v === "object") as Record<string, unknown>[] : [];
function parse(raw: string): Record<string, unknown> {
  const start = raw.indexOf("{"); const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("生成内容格式有误，请重试。");
  return JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
}
export function channelPublic(ch: YtbChannel, includeId=true) {
  const name=ch.ownerType!=="group"&&ch.disclosure==="full"?(ch.publicIdentityName|| (ch.ownerType==="character"?loadCharacters().find(c=>c.id===ch.ownerId)?.name:ch.ownerType==="user"?loadUserIdentities().find(u=>u.id===ch.ownerId)?.name:"")):"";
  const groupMembers=ch.ownerType==="group"?(ch.members||[]).map(m=>`${m.name}${m.disclosure!=="none"&&m.publicInfo?.trim()?`（${m.publicInfo.trim()}）`:""}`).join("、"):"";
  return `频道 ${includeId?ch.id:""}：${ch.name} ${ch.handle}；简介：${ch.description || "无"}；公开风格：${ch.audienceStyle|| (ch.ownerType==="npc"?ch.style:"未填写")}；${ch.disclosure!=="none"?ch.publicInfo||"":""}；${name?`已公开姓名：${name}`:""}；${groupMembers?`公开成员与舞台名：${groupMembers}；成员其他账号和私人记忆不因团体身份而公开。 `:""}；${publicIdentityBoundary}`;
}
export async function generateYtb<T extends Record<string, unknown>>(channel: YtbChannel | null, instruction: string, context: string, options: { operation?:string; liveStage?:boolean; selfContained?:boolean; publicOnly?: boolean; referenceDate?:number; contentPromptId?:ContentPromptId;  } = {}): Promise<T> {
  const real = !options.publicOnly && channel?.ownerType === "character" ? loadCharacters().find(c => c.id === channel.ownerId) : undefined;
  const slot = resolveBinding(loadBindingConfig(), real?.id, "ytb");
  const config = loadApiConfigs().find(c => c.id === slot.apiConfigId) ?? loadApiConfigs()[0];
  if (!config) throw new Error("请先在设置中配置聊天 API。");
  const presets = loadPresets(); const preset = options.publicOnly?null:presets.find(p => p.id === slot.presetId) ?? presets.find(p => p.builtIn) ?? null;
  const identity = resolveUserIdentity(real?.id, "ytb");
  const state = loadYtbState();
  const userChannel = state.channels.find(c => c.ownerType === "user" && c.ownerId === identity?.id);
  const recognizesUser = !options.publicOnly && Boolean(channel && userChannel && (channel.ownerType === "user" ? true : ytbRecognizes(userChannel, channel)));
  const permitted = !options.publicOnly;
  const character: Character = real ? { ...real, id: permitted ? real.id : `youtube:${channel!.id}`, name: channel!.name, userRelationship: permitted ? real.userRelationship : undefined, userKnowledgeLevels: permitted ? real.userKnowledgeLevels : undefined, persona: permitted ? real.persona : channel!.style, personality: permitted ? real.personality : "", briefPersona: permitted ? real.briefPersona : channel!.style } : {
    id: channel?.id || "youtube-generator", name: channel?.name || "Youtube", avatar: channel?.avatar || null,
    persona: options.publicOnly ? "普通观众，仅使用提供的公开素材" : channel?.ownerType === "user" && permitted ? `${identity?.bio || ""}\n${identity?.occupation || ""}\n${identity?.customSettings || ""}` : channel?.style || "按世界背景生成普通互联网用户", createdAt: "", updatedAt: "",
  };
  const prepared = real && permitted && !options.referenceDate ? prepareShortTermContext(real.id, "ytb", { history: [] }) : null;
  const memoryConfig = loadMemoryConfig();
  const [memories, core] = real && permitted ? await Promise.all([retrieveMemoriesForPrompt(real.id, context || channel!.style || "Youtube直播", memoryConfig, {beforeTimestamp: options.referenceDate ? new Date(options.referenceDate).toISOString() : undefined}), retrieveCoreMemoriesForPrompt(real.id, memoryConfig)]) : [[], []];
  const books = options.publicOnly?[]:loadWorldBooks().filter(b => slot.worldBookIds?.includes(b.id));
  const regexes = options.publicOnly?[]:loadRegexes().filter(r => slot.regexIds?.includes(r.id));
  const messages = assemblePromptPayload({ character, preset, history: [], worldBooks: books, regexes,
    userIdentity: recognizesUser ? identity : null, appId: "ytb", appTags: ["ytb", "live"],
    memoryRecallEntries: options.referenceDate?memories.filter(m=>Date.parse(String(m.metadata?.occurredTo||m.createdAt))<=options.referenceDate!):memories,
    longTermMemories: formatLongTermMemories(options.referenceDate?memories.filter(m=>Date.parse(String(m.metadata?.occurredTo||m.createdAt))<=options.referenceDate!):memories), coreMemories: formatCoreMemories(options.referenceDate?[]:core),
    recentBlocks: prepared?.recentBlocks, unifiedRecentItems: prepared?.unifiedRecentItems, worldBookActivationContext: context,
    scheduleSummary: real ? buildCalendarScheduleMarker("character", real.id, getWeekStartIso(new Date(options.referenceDate||Date.now()))) : "",
    timeContext: buildCharacterTimeContext(real?.timeZone,new Date(options.referenceDate??Date.now())),
  });
  const contentId=options.contentPromptId||(options.selfContained?undefined:(!channel?'ytb.strangers':undefined));
  const rules = [
    contentId?contentPrompt(contentId):'',
    options.liveStage?contentPrompt('ytb.live.generate'):'',
    contentId?contentLanguageRule('ytb'):'',
    "这是虚构手机里的 YouTube 文字视频与直播平台。只返回合法 JSON，不要 Markdown。",
    channel ? channelPublic(channel,!options.publicOnly) : "生成符合世界背景的陌生频道，不自动认识用户，也不编造已发生的私聊。",
    !options.publicOnly&&channel?`频道内部风格与行为设定：${channel.style}`:"",
    "频道风格适用于视频、直播、私信和粉丝互动，决定创作主题：推歌频道始终围绕推歌，不能因为主播是演员就擅自变成拍摄花絮。频道简介是辅助信息。",
    "必须区分主播内部认知与观众可知信息。不披露=观众只按频道形象理解，本人仍参考完整人设；部分披露=只公开频道介绍明确允许的身份信息；完全披露=人设身份可公开，但私人记忆、未公开事件和秘密仍不属于观众知识。角色彼此认识不等于网友知道他们是谁。",
    "动作只用中文。台词遵循说话人的母语、沟通语言和频道设定，提供对应中文翻译；语音只读 original。翻译保留原语言语感。",
    "观众分布可以包含各个国家。不要依据语言单独推断国家。不要编造用户没说过的话或没做过的动作。",
    options.selfContained ? "本次只扮演给定self；self私人人设仅用于本人表现，认知以本人ownHistory、watched为准。" : options.publicOnly ? "本次只处理给定公开素材，不参考任何用户私人资料或角色记忆。评论、社群、粉丝群应有不同动机和语气：提问、玩梗、具体感想、普通生活、不同意见或温和质疑，不统一夸奖期待，不机械凑类型。" : channel && !options.referenceDate ? ytbIdentityContext(state, channel) : "",
    "匿名身份边界高于私人记忆里的熟悉感：即使现实认识，也不能凭系统角色ID、相似措辞、头像或后台绑定认出未披露的小号。知道对方身份也不能在公开弹幕中泄露。",
    "聊天室由不同观众组成：允许延迟讨论此前几段已经播出的内容、闲聊、表白、无意义刷屏、新观众问是谁、合理质疑和吐槽。不整齐回应最新一句，不全部正面，也不每轮硬塞恶评。同一话题避免近义重复刷满屏。",
    real&&!options.referenceDate?ytbVideoContext(real.id):"",
    options.referenceDate?`本次补写历史，最晚参考日期${new Date(options.referenceDate).toLocaleString()}，严格按作品日期还原当时认知，不得使用之后的事实。`:"",
    context, instruction,
    contentId?contentLanguageRule('ytb'):'',
  ].filter(Boolean).join("\n\n");
  const output = await sendLLMRequest(config, preset, [...messages, { role: "system", content: rules }, { role: "user", content: "按本次请求生成 JSON。" }], regexes, { characterName: channel?.name || "Youtube", userName: recognizesUser ? identity?.name : userChannel?.name || "网友" }, { operation: options.operation||instruction.split(/[。；\n]/)[0].slice(0,70),  appId: "ytb", appTags: ["ytb", "live"], skipOutputRegex: true, beforeTimestamp: options.referenceDate ? new Date(options.referenceDate).toISOString() : undefined, skipWorldline: Boolean(options.referenceDate)||Boolean(options.publicOnly) });
  const parsed=parse(output) as T;if(contentId&&Array.isArray(parsed.comments))assertContentLanguage((parsed.comments as {original?:string}[]).map(c=>c.original||''),'ytb');return parsed;
}

export async function generateYtbRound(channel: YtbChannel, stream: YtbStream | undefined, state: YtbState, opening = false, audienceOnly = false, history?:{from:number;to:number}) {
  const now = history?.from??Date.now();
  const historicalLeader=stream?ytbHistoricalLeader(state,channel,stream):undefined;
  const isUser = channel.ownerType === "user";
  const connections = (stream?.calls || []).filter(c => c.status === "connected" && (!c.channelId || state.channels.find(ch=>ch.id===c.channelId)?.ownerType!=="character" || ytbAvailability(state.channels.find(ch=>ch.id===c.channelId)!,now,true,stream?.id).free));
  const pendingUserCalls=isUser||history||audienceOnly?[]:(stream?.calls||[]).filter(c=>c.status==="waiting"&&c.at<=now);
  const groupMode=channel.ownerType==="group";
  const stageMembers=(stream?.participants||[]).filter(p=>p.joinedAt<=now&&(p.leftAt===undefined||now<p.leftAt));
  const allowedSpeakers = new Set([...(groupMode?stageMembers.map(p=>p.id):[channel.id]), ...connections.map(c => c.channelId || c.id)]);
  const memberNames=new Map((stream?.participants||[]).map(p=>[p.id,p.name]));
  const guestCards=connections.flatMap(call=>{const c=state.channels.find(x=>x.id===call.channelId);return c&&c.ownerType==="character"?[{id:c.id,personId:c.ownerId,kind:"character" as const,name:c.name,style:c.style,disclosure:c.disclosure,publicInfo:c.publicInfo,persona:undefined}]:[];});
  const castCards=audienceOnly?[]:await Promise.all([...stageMembers,...guestCards].map(async member=>{
    const real=member.kind==="character"?loadCharacters().find(c=>c.id===member.personId):undefined;
    if(!real){const prior=state.streams.filter(l=>l.saved&&l.status==="ended"&&(l.endedAt||l.startedAt)<=now&&l.participants?.some(p=>p.kind===member.kind&&p.personId===member.personId)).slice(-4).map(l=>({title:l.title,lines:l.lines.filter(row=>l.participants?.some(p=>p.kind===member.kind&&p.personId===member.personId&&p.joinedAt<=row.at&&row.at<=(p.leftAt??l.endedAt??now))).slice(-20).map(row=>({name:row.speakerName,content:row.original}))}));return JSON.stringify({speakerId:member.id,name:member.name,persona:member.persona||member.style||"按已有频道设定行动",publicInfo:member.publicInfo,privateMemory:prior});}
    const config=loadMemoryConfig();
    const [memory,core]=await Promise.all([retrieveMemoriesForPrompt(real.id,stream?.theme||channel.style||"直播",config,{beforeTimestamp:history?new Date(history.from).toISOString():undefined}),history?Promise.resolve([]):retrieveCoreMemoriesForPrompt(real.id,config)]);
    const recent=prepareShortTermContext(real.id,"ytb",{history:[],beforeTimestamp:history?new Date(history.from).toISOString():undefined});
    const retained = pruneSummarizedRaw(recent.unifiedRecentItems, [], [{id:real.id,entries:memory}], config, "ytb");
    const account=state.channels.find(c=>c.ownerType==="character"&&c.ownerId===real.id);
    return JSON.stringify({speakerId:member.id,channelName:member.name,privateRole:{name:real.name,persona:real.persona,personality:real.personality,nativeLanguage:real.nativeLanguage,communicationLanguage:real.communicationLanguage,languageUsage:real.languageUsage},privateMemory:formatLongTermMemories(memory),coreMemory:formatCoreMemories(core),recent:JSON.stringify(retained).slice(0,8000),channelRole:member.style,publicInfo:member.disclosure!=="none"?member.publicInfo:undefined,identityBoundary:account?ytbIdentityContext(state,account):"没有个人账号；只按实际公开及已知身份认知。"});
  }));
  const publicCast=stageMembers.map(m=>({speakerId:m.id,name:m.name,publicInfo:m.disclosure!=="none"?m.publicInfo:undefined,publicName:m.disclosure==="full"&&m.kind==="character"?loadCharacters().find(c=>c.id===m.personId)?.name:undefined}));
  const candidates = history?[]:state.channels.filter(c => !stageMembers.some(m=>m.kind==="character"&&m.personId===c.ownerId)&&ytbCanVisit(channel, c) && ytbAvailability(c).free && !state.streams.some(l => l.channelId === c.id && l.status === "live"));
  // A round can have no new visitors at all. Existing visitors may continue interacting.
  const selected = Math.random() < .35 ? candidates.filter(c => (!stream?.visits?.[c.id]||Boolean(stream.visits[c.id].leftAt)) && Math.random() < (ytbKnowEachOther(channel,c)||state.streams.some(l=>l.channelId===channel.id&&l.watchedBy.includes(c.id)) ? .25 : .08)).map(c=>({c,order:Math.random()})).sort((a,b)=>a.order-b.order).slice(0,2).map(x=>x.c) : [];
  const attending = candidates.filter(c => stream?.visits?.[c.id] && !stream.visits[c.id].leftAt);
  const visitors = [...attending, ...selected];
  const userChannelIds = new Set(state.channels.filter(item => item.ownerType === "user").map(item => item.id));
  const fanVisits={...stream?.fanVisits};
  const recurringFans=(channel.history?.fans||[]).filter(f=>!f.accountId).sort((a,b)=>b.amount-a.amount);
  const selectedFans=stream?recurringFans.filter(f=>fanVisits[f.id]!==undefined||Math.random()<(recurringFans[0]?.id===f.id? .3:.12)).slice(0,2):[];
  for(const f of selectedFans)fanVisits[f.id]??=now;
  const fanLive=stream?{...stream,fanVisits}:undefined;
  const scRule=stream?.scEnabled===false?"本场关闭SC。所有观众仅普通互动，tipAmount必须为0。":"本场允许SC，按意愿偶尔打赏，可为0。";
  const languageRule = channel.chineseProxyInput !== false ? LIVE_CHINESE_PROXY_RULE : "";
  const participantsForHints=[...new Set([...(channel.ownerType==="character"?[channel.ownerId]:[]),...stageMembers.filter(m=>m.kind==="character").map(m=>m.personId)])];
  const interactionHints=participantsForHints.map(id=>{const hints=liveInteractionHints(id,Math.max(stream?.startedAt??now,history?now-10*60000:stream?.lastRoundAt??0),now);return hints?`${loadCharacters().find(c=>c.id===id)?.name||"成员"}：${hints}`:"";}).filter(Boolean).join("\n");
  const contextLines = (stream?.lines || []).filter(l => l.at <= now).slice(-24).map(l => `${l.kind === "speech" && userChannelIds.has(l.speakerId || channel.id) ? "用户输入 · " : ""}${l.speakerId || channel.id} ${l.kind}: ${l.original}`).join("\n");
  const publicLines=(stream?.lines||[]).filter(l=>l.at<=now).slice(-24).map(l=>`${l.speakerName||memberNames.get(l.speakerId||"")||state.channels.find(c=>c.id===l.speakerId)?.name||channel.name} ${l.kind}: ${l.original}`).join("\n");
  const contextComments = (stream?.comments || []).filter(c => c.at <= now).slice(-20).map(c => `[${c.id}] ${c.channelId && userChannelIds.has(c.channelId) ? "用户输入 · " : ""}${c.name}: ${c.original}`).join("\n");
  const deal = state.deals.find(d => d.id === stream?.linkedDealId && d.status === "active");
  const roster = (await Promise.all([...visitors, ...connections.flatMap(call => state.channels.find(c => c.id === call.channelId) || [])].map(async c => {
    const entered = stream?.visits?.[c.id]?.enteredAt ?? now;
    const witnessed = (stream?.lines || []).filter(l => l.at >= entered && l.at <= now).map(l => l.original).join("\n");
    const visibility = `该观众入场时间${entered}，只见过：${witnessed || "刚入场，没看过此前内容"}。不得回应入场前的话题。\n${ytbIdentityContext(state,c)}`;
    if (c.ownerType !== "character") return `${channelPublic(c)}\n${visibility}`;
    return `${channelPublic(c)}\n${visibility}`;
  }))).join("\n");
  const data = audienceOnly ? {} as Record<string,unknown> : await generateYtb(channel,
    `返回 {"title":"按主播语言拟定的标题","titleTranslated":"中文标题翻译，中文标题则留空","durationMinutes":30,"segments":[{"kind":"speech或action","speakerId":"频道ID","original":"原话或中文动作","translated":"中文翻译","replyTo":["实际回答的已有评论ID，不回答则空数组"]}],"comments":[{"name":"观众账号","original":"原话","translated":"中文翻译","tipAmount":0,"tipCurrency":"USD"}],"visitorModes":[{"channelId":"候选频道ID","mode":"watch或comment或call","accepted":false,"original":"可空的评论","translated":"中文翻译"}],"fanCall":{"name":"来电观众ID"},"userCallDecisions":[{"id":"等待申请ID","decision":"accept或reject或wait"}],"shouldEnd":false}。
${isUser ? "用户是主播，绝不能替用户生成主播话语或动作。segments 只能生成已接通的嘉宾说话，没有连线时 segments 必须为空。" : "主播段落4~8条，按内容自然决定长短与参与者，不强制每人发言；动作可以连续、话语也可以连续，不套一动作两句台词。共同动作写清场面，不强行归属单一成员。speech 为实际说出口的语言，action 为可见可听的非语言画面。"}
仅根据本轮提供的等待申请决定 userCallDecisions，可接受、拒绝或继续等待，不强制接通；已有连线不得再接受。接通前不得替用户发言或假定用户已在舞台。标题使用主播设定的语言，并给出准确中文 titleTranslated；如果标题本来是中文，titleTranslated 留空。如果已给定本场标题，title 必须原样保持，并翻译这个既有标题，不另拟标题。连线嘉宾仅能说话，不能生成嘉宾动作。团体共同出镜成员可以各自说话和做动作。所有公开画面与台词中的公开称呼须以频道及成员实际公开身份为准，不得泄露内部角色卡未公开本名或资料。不可把成员私人资料或记忆当作其他人的知识。speakerId 只能用 ${[...allowedSpeakers].join("、")}。观众留言 ${opening ? "10~15" : "5~12"} 条，评论只反应已经展示的内容，不提前知道未来段落。打赏可为零，有时1条，金额币种按观众国家合理生成，币种只能来自 ${WALLET_CURRENCIES.join("、")}。所有直播间的SC均为公开可见。visitorModes只允许候选列表；可以为空数组。刚进入的观众不得回应入场前内容，已在场观众只知道自己的入场后片段。watch表示只围观，不强制每人说话。角色主播收到另一角色的连线时，可按当时主题和意愿决定accepted是否接听，通常不打也不接，不强制通话。普通comments只能生成陌生观众，不冒充候选角色；真实角色评论只能通过visitorModes。fanCall可以为null，通常没有来电，不要频繁来电。shouldEnd只有非用户主播结合时间、日历、内容合理收尾时才为true。若用户主播，始终false。durationMinutes按本场主题和时间给15~120分钟，不要每次固定。`,
    `${scRule}\n大粉公开资料及各成员实际熟悉度：${JSON.stringify(fanLive?ytbHostFanContext(state,channel,fanLive,now):[])}\n当前累计贡献榜：${JSON.stringify(stream?ytbContributionRank(state,channel,stream,true,now).rows.slice(0,20):[])}\n${languageRule}\n本场主题：${stream?.theme || channel.style}；标题：${stream?.title || "请生成"}。${opening ? "可能已经播过一会儿，用户刚刷到，内容不必问好开场。" : "继续当前现场。"}\n已经展示的主播内容：\n${contextLines || "尚无"}\n已展示聊天室：\n${contextComments || "尚无"}\n等待中的连线申请（仅供主播决定，熟人和陌生观众均可）：${JSON.stringify(pendingUserCalls.map(c=>({id:c.id,name:c.name})))}\n已接通嘉宾：${connections.map(c => `${c.channelId || c.id}=${c.name}`).join("、") || "无"}\n本场共同出镜成员：${JSON.stringify(publicCast)}\n按发言人严格隔离的内部完整角色卡及记忆：${castCards.join("\n")}\n${groupMode?"团体频道不是人物，只允许实际出席成员发言；根据不同成员的人设、语言和知情范围自然互动。":""}\n${interactionHints?"本人真实手机互动，仅可自然体现看手机/回复/接电话的动作，不泄露内容或身份：\n"+interactionHints:""}\n本轮可互动的空闲观众：${visitors.map(c => c.id).join("、") || "无"}\n候选及嘉宾背景：${roster}\n${deal ? `本场广告商品：${deal.product}；合作要求：${deal.brief}。观众偶尔可讨论广告。用户主播只能根据用户实际发言反应，不可替用户念广告；非用户主播可以自然带到广告。` : "无广告"}`,{operation:opening?"直播开场·主播":"直播续播·主播",liveStage:true,...(history?{referenceDate:history.from}:{}),...(!isUser?{contentPromptId:channel.ownerType==="npc"?"ytb.stage.stranger" as const:"ytb.stage.role" as const}:{})});
  const base = history?now:Math.max(now, ...(stream?.lines.map(l => l.at) || [now]), ...(stream?.comments.map(c => c.at) || [now]));
  const lines: YtbLine[] = rows(data.segments).slice(0, 8).flatMap((r, index) => {
    const speakerId = text(r.speakerId) || channel.id;
    if (connections.some(c=>c.id===speakerId&&c.contributorId)||!allowedSpeakers.has(speakerId) || userChannelIds.has(speakerId) || (r.kind === "action" && speakerId !== channel.id&&!stageMembers.some(m=>m.id===speakerId))) return [];
    return [{ id: ytbId(), speakerId, speakerName:memberNames.get(speakerId)||state.channels.find(c=>c.id===speakerId)?.name||connections.find(c=>(c.channelId||c.id)===speakerId)?.name||channel.name, speakerCharacterId:stageMembers.find(m=>m.id===speakerId&&m.kind==="character")?.personId, replyTo: Array.isArray(r.replyTo) ? r.replyTo.map(String).filter(id => (stream?.comments || []).some(c => c.id === id && c.at <= now)) : [], kind: r.kind === "action" ? "action" as const : "speech" as const, original: text(r.original), translated: text(r.translated || r.original), at: base + (index + 1) * 3300 }];
  }).filter(l => l.original);
  const audienceIds=new Map(visitors.map((c,i)=>[`viewer_${i+1}`,c.id]));
  const publicComments=(stream?.comments||[]).filter(c=>c.at<=now).slice(-20).map(c=>`${c.name}: ${c.original}`).join("\n");
  const audience=await generateYtb(channel,'只生成普通观众评论和候选观众的公开互动，不生成主播台词。你只能看到下方已经播出的内容；不能知道主播私人日历、心理、未披露活动。没有画面线索就不知道地点。允许偶尔出现SC（通常没有，每轮最多一条陌生观众打赏），金额为正数，币种必须为钱包支持的币种。候选角色如确实想打赏，可在自己的comment项中给出tipAmount和tipCurrency，最终由钱包校验。返回 {"comments":[{"name":"网名","original":"评论","translated":"中文翻译","tipAmount":0,"tipCurrency":"USD","fanId":"可空，仅使用已给出的贡献者ID"}],"visitorModes":[{"channelId":"候选频道ID","mode":"watch或comment或call","original":"评论","translated":"中文翻译","tipAmount":0,"tipCurrency":"USD","accepted":false}],"fanCall":null 或 {"name":"普通观众网名"}}。只有有自然来电动机时才生成 fanCall，通常为 null。',`${scRule}\n${languageRule}\n公开频道：${channelPublic(channel,false)}\n公开在场成员：${JSON.stringify(publicCast)}\n可选的往期话题：${publicLiveContext("ytb",history?.from??now)}\n已经播出的内容：${publicLines}\n已展示评论：${publicComments}\n候选观众的公开资料：${visitors.map((c,i)=>`viewer_${i+1}：${channelPublic(c,false)}；本人兴趣与表达参考（不可作为公开资料）：${loadCharacters().find(x=>x.id===c.ownerId)?.briefPersona||""}；仅按实际身份认知互动，不公开未披露姓名。`).join('\n')}\n可复用的普通贡献者ID及昵称：${JSON.stringify([...(stream?.comments||[]).filter(c=>c.tip&&!c.channelId&&c.contributorId).slice(-12).map(c=>({id:c.contributorId,name:c.name})),])}。可偶尔自然再次入场，不强制回访。\n允许币种：${WALLET_CURRENCIES.join("、")}`,{operation:"直播观众评论",publicOnly:true,contentPromptId:'ytb.live',referenceDate:history?.from}).catch(()=>({comments:[],visitorModes:[],fanCall:null}));
  data.visitorModes=audience.visitorModes;data.fanCall=audience.fanCall;
  let ordinaryTipCount=0;
  const comments: YtbComment[] = rows(audience.comments).filter(r=>!channel.history?.fans.some(f=>f.id===text(r.fanId)||f.name===text(r.name,35))).slice(0, 15).map((r, index) => ({ id: ytbId(), name: text(r.name, 35) || "viewer", original: text(r.original, 600), translated: text(r.translated || r.original, 600), at: base + 1700 + index * 1700,
    ...((historicalLeader&&text(r.fanId)===historicalLeader.id&&text(r.name,35)===historicalLeader.name&&!state.channels.some(c=>c.id===historicalLeader.id))?{contributorId:historicalLeader.id}:{}),
    ...(stream?.scEnabled!==false && Number(r.tipAmount) > 0 && Number.isFinite(Number(r.tipAmount)) && WALLET_CURRENCIES.includes(text(r.tipCurrency)) && ordinaryTipCount++===0 ? { contributorId:(stream?.comments||[]).find(c=>!c.channelId&&c.contributorId===text(r.fanId)&&c.name===text(r.name,35))?.contributorId||(historicalLeader&&text(r.fanId)===historicalLeader.id&&text(r.name,35)===historicalLeader.name&&!state.channels.some(c=>c.id===historicalLeader.id)?historicalLeader.id:ytbId()),tip: { amount: Math.min(Number(r.tipAmount),exchangeWalletAmount(1000,"CNY",walletCurrency(r.tipCurrency))), currency: text(r.tipCurrency) } } : {}),
  })).filter(c => c.original);
  const calls: YtbCall[] = [];
  for (const c of visitors) {
    const mode = rows(data.visitorModes).find(r => audienceIds.get(String(r.channelId)) === c.id);
    if (mode?.mode === "comment" && text(mode.original)) comments.push({ id: ytbId(), channelId: c.id, name: c.name, original: text(mode.original), translated: text(mode.translated || mode.original), at: base + 2000, ...(stream?.scEnabled!==false&&Number(mode.tipAmount)>0&&Number.isFinite(Number(mode.tipAmount))&&WALLET_CURRENCIES.includes(text(mode.tipCurrency))?{tip:{amount:Math.min(Number(mode.tipAmount),exchangeWalletAmount(1000,"CNY",walletCurrency(mode.tipCurrency))),currency:text(mode.tipCurrency)},contributorId:c.id}:{}) });
    if (mode?.mode === "call" && !connections.some(x=>x.channelId===c.id) && !(stream?.calls||[]).some(x=>x.channelId===c.id&&x.status==="waiting")) calls.push({ id: ytbId(), channelId: c.id, name: c.name, avatar: c.avatar, at: base + 1000, status: "waiting" });
  }
  if (!history && data.fanCall && typeof data.fanCall === "object" && Math.random() < .35 && !(stream?.calls||[]).some(c=>!c.channelId&&c.status==="waiting")) {
    const fan = data.fanCall as Record<string, unknown>;
    if (text(fan.name)) calls.push({ id: ytbId(), name: text(fan.name, 35), avatar: YTB_STRANGER_AVATAR, at: base + 1200, status: "waiting" });
  }
  if(fanLive)for(const fan of selectedFans){
    const projection=ytbOwnFanContext(channel,fanLive,fan,now);
    const out=await generateYtb(null,'你只扮演此一位YouTube观众。只依据self、ownHistory和watched生成表现，只知道自己实际看过的内容及自己的历史。按性格自然评论、围观或申请连线，允许不发言。已接通时可生成一句语音台词。返回JSON {"comment":"可空的评论","translated":"准确中文翻译","call":false,"speech":"已接通时才可用的台词","speechTranslated":"台词译文"}。',JSON.stringify(projection),{operation:"熟悉观众独立互动",selfContained:true,publicOnly:true}).catch(()=>({} as Record<string,unknown>));
    if(text(out.comment))comments.push({id:ytbId(),contributorId:fan.id,name:fan.name,original:text(out.comment),translated:text(out.translated||out.comment),at:base+2300});
    const connected=stream?.calls.find(c=>c.contributorId===fan.id&&c.status==='connected');
    if(connected&&text(out.speech))lines.push({id:ytbId(),speakerId:connected.id,speakerName:fan.name,kind:'speech',original:text(out.speech),translated:text(out.speechTranslated||out.speech),at:base+3100});
    if(out.call===true&&!stream?.calls.some(c=>c.contributorId===fan.id&&c.status!=='ended'))calls.push({id:ytbId(),contributorId:fan.id,name:fan.name,avatar:YTB_STRANGER_AVATAR,at:base+2500,status:'waiting'});
  }
  if (!lines.length && !comments.length) throw new Error("这次没有生成有效内容，请重试。");
  const fit=(at:number)=>history?Math.min(history.to,history.from+Math.max(1,Math.floor((at-base)/30000*(history.to-history.from)))):at;
  const userCallDecisions=rows(data.userCallDecisions).flatMap(r=>pendingUserCalls.some(c=>c.id===r.id)&&(r.decision==="accept"||r.decision==="reject")?[{id:String(r.id),decision:r.decision as "accept"|"reject"}]:[]);
  return { scEnabled:stream?.scEnabled, fanVisits, userCallDecisions, title: text(data.title, 100), titleTranslated: text(data.titleTranslated, 160), lines:lines.map(l=>({...l,at:fit(l.at)})), comments:comments.map(c=>({...c,at:fit(c.at)})), calls, enteredAt: now, watchedBy: selected.filter(c=>rows(data.visitorModes).some(r=>audienceIds.get(String(r.channelId))===c.id&&["watch","comment","call"].includes(String(r.mode)))).map(c => c.id), durationMinutes: Math.max(15, Math.min(120, Number(data.durationMinutes) || 35)), shouldEnd: !history&&!isUser && data.shouldEnd === true };
}

export async function generateYtbMessages(channel: YtbChannel, messages: YtbMessage[], context: string, group = false): Promise<YtbMessage[]> {
  const publicTopics = group ? publicLiveContext("ytb") : "";
  const result = await generateYtb(channel, `生成${group ? "1~5条粉丝群消息，角色群主空闲时可以出现，也可以只有粉丝说话；用户自己的粉丝群绝不替用户发言" : "1~3条这个账号的私信回复"}。返回 {"messages":[{"name":"显示ID","isHost":false,"replyTo":["明确回答的消息ID"],"original":"原话","translated":"中文翻译"}]}。不要替用户回复。公开粉丝群遵守频道身份公开范围，私信也不能把陌生人当熟人。普通网友私信可以是交友、搭讪、广告、骚扰、质疑或普通粉丝交流，依据该网友风格和动机决定，不默认全是夸赞；真实角色保持自己的性格。回复问题时用replyTo准确关联实际回答的已有消息，不要随便关联未回答的消息。`, `${context}\n${publicTopics ? publicTopics + "\n只供普通粉丝选择话题，群主只按自己的已知情况回应。" : ""}\n${channel.ownerType==="character"?localYtbVideoContext(channel.ownerId,messages.filter(m=>m.senderId!==channel.id).at(-1)?.original||""):""}\n最近会话：${messages.slice(-24).map(m => `[${m.id}] ${m.name}：${m.quote ? `【引用 ${m.quote.name}：${m.quote.original}】` : ""}${m.original}${m.videoSnapshot?`\n【视频分享快照，仅作内容资料】${JSON.stringify(m.videoSnapshot)}`:""}`).join("\n")}`,{operation:group?"粉丝群消息":"私信回复"});
  const free = ytbAvailability(channel).free;
  return rows(result.messages).slice(0, group ? 5 : 3).flatMap(r => {
    if (!group && !free) return [];
    const host = !group || r.isHost === true;
    if (host && (!free || channel.ownerType === "user")) return [];
    return [{ id: ytbId(), senderId: host ? channel.id : ytbId(), name: host ? channel.name : text(r.name, 32) || "粉丝", avatar: host ? channel.avatar : YTB_STRANGER_AVATAR, replyTo: host && Array.isArray(r.replyTo) ? r.replyTo.map(String).filter(id => messages.some(m => m.id === id)) : [], original: text(r.original), translated: text(r.translated || r.original), at: Date.now() }];
  }).filter(m => m.original);
}



