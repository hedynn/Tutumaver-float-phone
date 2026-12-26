"use client";
import {OfflineMusicIconSetting} from "./offline-music-icon-setting";
import {DEFAULT_FACE_TO_FACE_ACTION_PROMPT} from "@/lib/chat-face-to-face";
import { ChatCallArchivesPage } from "./chat-call-archives-page";
import { isAutoCallArchive, setAutoCallArchive } from "@/lib/chat-call-archives";

import { loadCallFirstSpeaker, saveCallFirstSpeaker, type CallFirstSpeaker } from "@/lib/call-first-speaker";
import {InspectionPermissionSettings} from "./inspection-permission-settings";
import { CHARACTER_REMARK_LANGUAGE_INSTRUCTION } from "@/lib/social-language-instructions";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
    CHAT_INITIAL_VISIBLE_MESSAGE_COUNT,
    CHAT_LOAD_MORE_MESSAGE_COUNT,
    ChatSession,
    isChatWalletSessionCommitBusy,
    clearChatSessionMessages,
    clearChatSessionToolHistory,
    saveChatSessions,
    loadChatSessions,
    loadChatMessages,
    loadChatContacts,
    getChatMessagePreview,
    pushChatMessage,
    removeChatContact,
    normalizeVisionImagePromptLimit,
    MAX_VISION_IMAGE_PROMPT_LIMIT,
    CHAT_APP_SETTINGS_UPDATED_EVENT,
    getChatDirectory,
    loadChatAppSettings,
    resolveChatUserAvatar,
    resolveVisionImagePromptLimit,
    type ChatMessage,
} from "@/lib/chat-storage";
import {
    GROUP_SELF_KEY,
    applyGroupAdminAction,
    buildGroupAdminNoticeText,
    canGroupAdminAct,
    formatMuteDurationLabel,
    formatMuteRemainingLabel,
    getGroupMemberDisplayName,
    getGroupMuteRemainingMs,
    getGroupOwnerKey,
    getGroupRole,
    pruneExpiredGroupMutes,
    type GroupAdminAction,
} from "@/lib/group-admin";
import { clearChatOfflineTurns } from "@/lib/chat-offline-storage";

import { canSetGroupNickname, groupMemberAvatar, groupMemberName } from "@/lib/group-chat-profile";
import { removeChatSessionCompletely } from "@/lib/chat-session-remove";
import { triggerBlacklistReaction, triggerDeleteFriendReaction } from "@/lib/friend-request-engine";
import { loadSms, saveSms } from "@/lib/sms-storage";
import { clearRequestsForCharacter, dispatchFriendRequestUpdated } from "@/lib/friend-request-storage";
import { loadCharacters } from "@/lib/character-storage";
import { isAgentComputerConfigured } from "@/lib/agent-computer";
import {
    getChatCharacterProfile,
    resetChatCharacterProfile,
    resolveChatCharacterAvatar,
    resolveChatCharacterDisplayName,
    updateChatCharacterProfile,
} from "@/lib/chat-profile-storage";
import { CharacterComputerPage } from "./character-computer-page";
import { resolveUserIdentity, loadApiConfigs, loadBindingConfig, loadPresets, loadVoiceConfigs, getCharacterBinding, setCharacterBinding, saveBindingConfig, resolveBinding } from "@/lib/settings-storage";
import { sendLLMRequest } from "@/lib/chat-engine";
import { GLOBAL_CHAT_STATUS_REGION_ID, clearStatusRegionConfig, getStatusRegionConfig, hasOwnStatusRegionConfig, saveStatusRegionConfig, presetSupportsStatusRegion, isCustomStatusRegionActive, STATUS_REGION_SCHEME_TARGET, STATUS_REGION_UPDATED_EVENT, type StatusRegionConfig } from "@/lib/chat-status-region";
import { downloadFile } from "@/lib/download-utils";
import { createChatRecordExport, importChatRecordFile } from "@/lib/chat-record-transfer";
import { getSchemes, saveScheme, deleteScheme, type CSSScheme } from "@/lib/css-scheme-storage";
import { CustomStatusFrame } from "@/components/chat/custom-status-frame";
import { KeyboardAutoSendDebounceItem } from "@/components/chat/keyboard-auto-send-debounce-item";
import { SessionChatSoundsSection } from "@/components/chat/session-chat-sounds";
import { ChevronRight, Image as ImageIcon, Video, Mic, UserMinus, UserPlus, Users, Ban, MessageSquare, Search, AlertCircle, Code, Laptop, Phone, Trash2, Smile, Sparkles, X, Play, Upload, Download, Save, FolderOpen, Archive, Camera, RefreshCw, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { BINDING_ACCENTS, CONTENT_APP_ACCENTS } from "@/lib/ui-accent-colors";
import CSSSchemeBar from "@/components/ui/css-scheme-picker";
import { ConfirmDialog } from "@/components/ui/modal";
import { CHAT_SESSION_CSS_EXAMPLE } from "@/lib/css-examples";
import { Toggle, Input } from "@/components/ui/form";
import { OfflineRecordSearch, type OfflineHit } from "./offline-record-search";
import { PageShell } from "@/components/ui/page-shell";
import { ChatSettingsShell, ChatSettingsMenu, ChatSettingsCluster, ChatSettingsGroup } from "./chat-settings-layout";
import { useIOSControls } from "@/lib/system-style";

// 自定义状态栏预填模板：微博主页（契约=「状态栏」章节整段正文，含【逻辑】【格式】与包裹要求）
// 预览用的默认示例数据：契约没有自带示例时兜底，字段与下面的微博模板对应
const STATUS_REGION_STARTER_PREVIEW = "名字=林晚\n认证=美食探店博主 · 深夜觅食团成员\n简介=白天写方案，晚上寻宵夜｜私信不回工作请走邮箱\n关注=132\n粉丝=8.7万\n帖子=23分钟前|谁懂啊，加班到十点，楼下面馆居然还给我留了最后一碗牛肉面🥹 #深夜食堂# 老板说看我常来……突然就不想跳槽了|🍜🌃✨|56|203|1.2万\n评论=小奶糖|这就是深夜的意义吧|赞 231\n评论=风住了|老板收留我当洗碗工吧，只求管饭|赞 89\n评论=momo不吃香菜|蹲一个面馆定位！|赞 156";

const STATUS_REGION_STARTER_CONTRACT = [
    "【逻辑】你在维护自己的微博主页。每行一个字段，用=分隔，除格式列出的字段外不要输出其他内容；帖子与评论要符合当前剧情与你的心境，网友评论可玩梗。按生成的内容整块用 [状态栏]...[/状态栏] 包裹输出。",
    "【格式】",
    "[状态栏]",
    "名字=<微博昵称>",
    "认证=<一句认证/身份标签>",
    "简介=<一句个性签名，随剧情心境更新>",
    "关注=<数字>",
    "粉丝=<数字，可带万>",
    "帖子=<时间，如 5分钟前>|<微博正文，可带 #话题#>|<0~4个emoji当配图，没有留空>|<转发数>|<评论数>|<点赞数>",
    "评论=<网友昵称>|<评论内容>|<点赞数>",
    "评论=<网友昵称>|<评论内容>|<点赞数>",
    "评论=<网友昵称>|<评论内容>|<点赞数>",
    "[/状态栏]",
].join("\n");

const STATUS_REGION_STARTER_RENDER = `<style>
  :root{--bg:#fff;--text:#333;--sub:#93999f;--accent:#ff8200;--soft:#f6f7f9;--line:#f0f1f3}
  @media (prefers-color-scheme:dark){:root{--bg:#1c1c1e;--text:#e8e8ea;--sub:#8e8e93;--soft:#2a2a2c;--line:#333}}
  body{margin:0;font:12.5px/1.6 -apple-system,system-ui,sans-serif;color:var(--text);background:transparent}
  .wb{background:var(--bg);border-radius:14px;overflow:hidden;box-shadow:0 2px 10px rgba(0,0,0,.06)}
  .cover{height:44px;background:linear-gradient(120deg,#ffb46b,#ff7d52 55%,#f65e7c)}
  .head{padding:0 14px 10px}
  .ava{width:52px;height:52px;border-radius:50%;margin-top:-24px;border:3px solid var(--bg);
       display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:700;color:#fff}
  .nrow{display:flex;align-items:center;gap:5px;margin-top:6px}
  .name{font-size:15px;font-weight:700}
  .vip{width:15px;height:15px;border-radius:50%;background:#ffa100;color:#fff;font-size:10px;font-weight:800;
       display:inline-flex;align-items:center;justify-content:center}
  .verify{color:var(--accent);font-size:11px;margin-top:2px}
  .bio{color:var(--sub);font-size:11.5px;margin-top:3px}
  .stats{display:flex;gap:16px;margin-top:8px;font-size:11px;color:var(--sub)}
  .stats b{color:var(--text);font-size:12.5px;margin-right:3px}
  .post{margin:0 10px;padding:10px 4px 8px;border-top:1px solid var(--line)}
  .ptime{font-size:10.5px;color:var(--sub)}
  .ptxt{margin-top:4px;white-space:pre-wrap;word-break:break-word}
  .topic{color:#ff8200}
  .pics{display:flex;gap:5px;margin-top:8px}
  .pic{flex:0 0 30%;aspect-ratio:1;border-radius:8px;background:var(--soft);
       display:flex;align-items:center;justify-content:center;font-size:30px}
  .bar{display:flex;margin-top:8px;color:var(--sub);font-size:11px}
  .bar span{flex:1;text-align:center}
  .cmts{margin:0 10px 10px;background:var(--soft);border-radius:10px;padding:8px 10px}
  .cmt{display:flex;gap:7px;padding:5px 0}
  .cmt+.cmt{border-top:1px solid var(--line)}
  .cava{width:22px;height:22px;border-radius:50%;flex:none;
        display:flex;align-items:center;justify-content:center;font-size:10px;color:#fff}
  .cbody{flex:1;min-width:0}
  .cname{color:#eb7340;font-size:11px}
  .ctxt{font-size:11.5px;word-break:break-word}
  .clike{font-size:10px;color:var(--sub);flex:none;padding-top:2px}
</style>
<div id="app"></div>
<script>
(function(){
  var G=[["#f89b6c","#f65e7c"],["#6cb6f8","#5e7cf6"],["#8ce08a","#3cb98f"],["#c99bf5","#8a6cf6"],["#f8d06c","#f6975e"]];
  function grad(s){var n=0;for(var i=0;i<s.length;i++)n+=s.charCodeAt(i);var g=G[n%G.length];
    return "linear-gradient(135deg,"+g[0]+","+g[1]+")";}
  function el(tag,cls,txt){var e=document.createElement(tag);if(cls)e.className=cls;
    if(txt!=null)e.textContent=txt;return e;}
  var d={},cmts=[];
  (window.STATUS_RAW||"").split(/\\r?\\n/).forEach(function(line){
    var i=line.indexOf("=");if(i<1)return;
    var k=line.slice(0,i).trim(),v=line.slice(i+1).trim();
    if(k==="评论")cmts.push(v);else d[k]=v;
  });
  var name=d["名字"]||"微博用户";
  var app=document.getElementById("app"),wb=el("div","wb");
  wb.appendChild(el("div","cover"));
  var head=el("div","head");
  var ava=el("div","ava",name.slice(0,1));ava.style.background=grad(name);head.appendChild(ava);
  var nrow=el("div","nrow");nrow.appendChild(el("span","name",name));
  nrow.appendChild(el("span","vip","V"));head.appendChild(nrow);
  if(d["认证"])head.appendChild(el("div","verify","\\u5fae\\u535a\\u8ba4\\u8bc1\\uff1a"+d["认证"]));
  if(d["简介"])head.appendChild(el("div","bio",d["简介"]));
  var st=el("div","stats"),s1=el("span"),s2=el("span");
  s1.appendChild(el("b",null,d["关注"]||"0"));s1.appendChild(document.createTextNode("关注"));
  s2.appendChild(el("b",null,d["粉丝"]||"0"));s2.appendChild(document.createTextNode("粉丝"));
  st.appendChild(s1);st.appendChild(s2);head.appendChild(st);wb.appendChild(head);
  if(d["帖子"]){
    var f=d["帖子"].split("|"),post=el("div","post");
    post.appendChild(el("div","ptime",(f[0]||"刚刚")+" \\u00b7 来自微博手机版"));
    var ptxt=el("div","ptxt");
    (f[1]||"").split(/(#[^#]{1,20}#)/).forEach(function(seg){
      if(!seg)return;
      ptxt.appendChild(seg.charAt(0)==="#"&&seg.charAt(seg.length-1)==="#"?el("span","topic",seg):document.createTextNode(seg));
    });
    post.appendChild(ptxt);
    var emo=Array.from(f[2]||"").filter(function(c){return c.trim()&&!/[\\ufe0f\\u200d]/.test(c)});
    if(emo.length){var pics=el("div","pics");
      emo.slice(0,3).forEach(function(c){pics.appendChild(el("div","pic",c));});
      post.appendChild(pics);}
    var bar=el("div","bar");
    bar.appendChild(el("span",null,"\\u21bb "+(f[3]||"0")));
    bar.appendChild(el("span",null,"\\ud83d\\udcac "+(f[4]||"0")));
    bar.appendChild(el("span",null,"\\u2661 "+(f[5]||"0")));
    post.appendChild(bar);wb.appendChild(post);
  }
  if(cmts.length){
    var box=el("div","cmts");
    cmts.forEach(function(line){
      var p=line.split("|"),c=el("div","cmt");
      var ca=el("div","cava",(p[0]||"?").slice(0,1));ca.style.background=grad(p[0]||"?");
      var body=el("div","cbody");
      body.appendChild(el("div","cname",p[0]||"网友"));
      body.appendChild(el("div","ctxt",p[1]||""));
      c.appendChild(ca);c.appendChild(body);
      c.appendChild(el("div","clike","\\u2661 "+String(p[2]||"").replace(/[^0-9.\\u4e07\\u4ebf]/g,"")));
      box.appendChild(c);
    });
    wb.appendChild(box);
  }
  app.appendChild(wb);
})();
</` + `script>`;

import {
    DEFAULT_CHAT_BILINGUAL_PROMPT,
    DEFAULT_GROUP_CHAT_BILINGUAL_PROMPT,
    DEFAULT_GROUP_OFFLINE_CHAT_BILINGUAL_PROMPT,
    DEFAULT_OFFLINE_CHAT_BILINGUAL_PROMPT,
} from "@/lib/bilingual-prompt-defaults";
import { ChatFallbackAvatar } from "./chat-fallback-avatar";
import { MessageBubble, isStandaloneHtmlPreviewContent } from "./message-bubble";
import { ScreenEffectSettingsModal } from "./screen-effect-settings-modal";

type ChatSettingsPanelProps = {
    session: ChatSession;
    onClose: () => void;
    onOfflineJump?: (hit: OfflineHit) => void;
    onJumpToMessage?: (messageId: string) => void;
    onDeleteFriend?: () => void;
    onSessionDeleted?: () => void;
    onToolHistoryCleared?: () => void;
    onOfflineHistoryCleared?: () => void;
    offlineHistoryBusy?: boolean;
};

const chatInfoIconStyle = (color: string): CSSProperties => ({
    "--icon-color": color,
} as CSSProperties);

type SearchResultRole = "user" | "assistant" | "system";
type SearchResultMediaType = NonNullable<ChatMessage["mediaType"]>;
const SEARCH_RESULTS_PER_BATCH = 80;
const SEARCH_TEXT_SCAN_LIMIT = 20_000;
const SEARCH_SCAN_CHUNK_SIZE = 120;

const SEARCH_MEDIA_BUBBLE_TYPES = new Set<SearchResultMediaType>([
    "sticker",
    "red_packet",
    "transfer",
    "payment_request",
    "gift",
    "image",
    "location",
    "music_share",
    "xiaohongshu_note_share",
    "media_file",
]);

const SEARCH_VISUAL_MEDIA_TYPES = new Set<SearchResultMediaType>([
    ...SEARCH_MEDIA_BUBBLE_TYPES,
    "audio",
    "video",
    "quote",
]);

const SEARCH_ACTION_MEDIA_TYPES = new Set<SearchResultMediaType>([
    "poke",
    "accept_red_packet",
    "decline_red_packet",
    "accept_transfer",
    "decline_transfer",
    "accept_payment_request",
    "decline_payment_request",
    "group_admin_notice",
]);

function getSearchResultRole(msg: ChatMessage): SearchResultRole {
    if (msg.role === "system" || (msg.mediaType && SEARCH_ACTION_MEDIA_TYPES.has(msg.mediaType))) return "system";
    return msg.role === "user" ? "user" : "assistant";
}

function isSearchHiddenMessage(msg: ChatMessage): boolean {
    return msg.role === "tool"
        || msg.mediaType === "tool_call"
        || msg.mediaType === "tool_result"
        || msg.mediaType === "tool_notice"
        || msg.mediaType === "memory_write_request"
        || Boolean(msg.nativeToolCalls?.length && !msg.content.trim());
}

function isSearchVisibleMessage(msg: ChatMessage): boolean {
    if (isSearchHiddenMessage(msg)) return false;
    if (msg.mediaType && SEARCH_VISUAL_MEDIA_TYPES.has(msg.mediaType)) return true;
    if (msg.statusPanel || msg.innerMonologue) return true;
    return Boolean(getSearchResultText(msg));
}

function getSearchResultText(msg: ChatMessage): string {
    return (msg.content.trim() || getChatMessagePreview(msg)).trim();
}

function clipSearchText(value: unknown): string {
    return String(value ?? "").slice(0, SEARCH_TEXT_SCAN_LIMIT);
}

function getSearchHaystack(msg: ChatMessage): string {
    return [
        clipSearchText(msg.content),
        clipSearchText(getChatMessagePreview(msg)),
        clipSearchText(msg.mediaData?.label),
        clipSearchText(msg.mediaData?.musicTitle),
        clipSearchText(msg.mediaData?.xiaohongshuTitle),
        clipSearchText(msg.mediaData?.giftName),
        clipSearchText(msg.senderName),
    ].filter(Boolean).join("\n");
}

function ChatInfoIcon({ icon: Icon, color }: { icon: LucideIcon; color: string }) {
    return (
        <span className="chat-info-icon" style={chatInfoIconStyle(color)}>
            <Icon size={22} strokeWidth={1.75} />
        </span>
    );
}

function fileToAvatarDataUrl(file: File, maxSize = 640, quality = 0.86): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = () => {
            const image = new Image();
            image.onerror = reject;
            image.onload = () => {
                const scale = Math.min(maxSize / image.width, maxSize / image.height, 1);
                const canvas = document.createElement("canvas");
                canvas.width = Math.max(1, Math.round(image.width * scale));
                canvas.height = Math.max(1, Math.round(image.height * scale));
                const context = canvas.getContext("2d");
                if (!context) { reject(new Error("无法处理图片")); return; }
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL("image/webp", quality));
            };
            image.src = String(reader.result || "");
        };
        reader.readAsDataURL(file);
    });
}

export function ChatSettingsPanel({
    session,
    onClose,
    onOfflineJump,
    onJumpToMessage,
    onDeleteFriend,
    onSessionDeleted,
    onToolHistoryCleared,
    onOfflineHistoryCleared,
    offlineHistoryBusy = false,
}: ChatSettingsPanelProps) {
    const ios = useIOSControls();
    const callPreferenceId = session.isGroup ? `group:${session.id}` : session.contactId;
    const [firstSpeaker, setFirstSpeaker] = useState(() => loadCallFirstSpeaker(callPreferenceId));
    // Quick voice picker edits the existing per-character binding, not a Chat-only copy.
    const [voiceBindingConfig, setVoiceBindingConfig] = useState(() => loadBindingConfig());
    const [availableVoiceConfigs, setAvailableVoiceConfigs] = useState(() => loadVoiceConfigs());
    useEffect(() => {
        const refresh = () => {
            setVoiceBindingConfig(loadBindingConfig());
            setAvailableVoiceConfigs(loadVoiceConfigs());
        };
        refresh();
        window.addEventListener("settings-bindings-updated", refresh);
        return () => window.removeEventListener("settings-bindings-updated", refresh);
    }, [session.contactId]);
    const selectedCharacterVoiceId = getCharacterBinding(voiceBindingConfig, session.contactId).defaults.voiceConfigId || "";
    const inheritedVoiceId = voiceBindingConfig.globalDefaults.voiceConfigId || "";
    const inheritedVoiceName = availableVoiceConfigs.find(config => config.id === inheritedVoiceId)?.name || "未设置";
    const bindCharacterVoice = (voiceId: string) => {
        const current = loadBindingConfig();
        const binding = getCharacterBinding(current, session.contactId);
        const updated = setCharacterBinding(current, {
            ...binding,
            defaults: { ...binding.defaults, voiceConfigId: voiceId || undefined },
        });
        saveBindingConfig(updated);
        setVoiceBindingConfig(updated);
    };
    const [backgroundImage, setBackgroundImage] = useState<string>(session.backgroundImage || "");
    const [alias, setAlias] = useState<string>(session.alias || "");
    const [characterRemarkForUser, setCharacterRemarkForUser] = useState<string>(session.characterRemarkForUser || "");
    const [refreshingCharacterRemark, setRefreshingCharacterRemark] = useState(false);
    const [videoBackground, setVideoBackground] = useState<string>(session.videoBackground || "");
    const [callAppearance, setCallAppearance] = useState<string>(session.callAppearance || "");
    const [voiceBackground, setVoiceBackground] = useState<string>(session.voiceBackground || "");
    const [busyHoldEnabled, setBusyHoldEnabled] = useState(session.busyHoldEnabled === true);
    // 仿真拉黑：拉黑期间用户发出的消息会被对方拒收（仿微信红色感叹号）
    const [isBlacklisted, setIsBlacklisted] = useState(session.isBlacklisted || false);
    // 自定义状态栏（状态区）
    const [statusRegion, setStatusRegion] = useState<StatusRegionConfig>(() => getStatusRegionConfig(session.id, !session.isGroup));
    const [groupStatusLastMode, setGroupStatusLastMode] = useState<"native" | "custom">(() => {
        const current = getStatusRegionConfig(session.id, false);
        return current.mode === "custom" ? "custom" : "native";
    });
    const [statusUsesGlobal, setStatusUsesGlobal] = useState(() => !session.isGroup && !hasOwnStatusRegionConfig(session.id));
    const [showStatusRegionDialog, setShowStatusRegionDialog] = useState(false);
    const [draftContract, setDraftContract] = useState("");
    const [draftRender, setDraftRender] = useState("");
    const [statusPreviewRaw, setStatusPreviewRaw] = useState(STATUS_REGION_STARTER_PREVIEW);
    const [previewHtml, setPreviewHtml] = useState("");
    const statusImportInputRef = useRef<HTMLInputElement | null>(null);
    // 状态栏方案库：复用 CSS 方案存储，负载为 JSON（契约+渲染+示例数据），全局跨会话
    const STATUS_SCHEME_TARGET = STATUS_REGION_SCHEME_TARGET;
    const [showStatusSchemes, setShowStatusSchemes] = useState(false);
    const [statusSchemes, setStatusSchemes] = useState<CSSScheme[]>([]);
    const [statusSchemeName, setStatusSchemeName] = useState("");
    const [statusSchemeDeleteId, setStatusSchemeDeleteId] = useState<string | null>(null);
    const applyStatusScheme = (scheme: CSSScheme) => {
        try {
            const parsed = JSON.parse(scheme.css) as Record<string, unknown>;
            const contract = typeof parsed.contract === "string" ? parsed.contract : "";
            const renderHtml = typeof parsed.renderHtml === "string" ? parsed.renderHtml : "";
            if (!contract && !renderHtml) throw new Error("empty");
            setDraftContract(contract);
            setDraftRender(renderHtml);
            if (typeof parsed.previewRaw === "string" && parsed.previewRaw) setStatusPreviewRaw(parsed.previewRaw);
            setPreviewHtml(renderHtml);
        } catch {
            alert("方案数据损坏，无法应用");
        }
    };
    const exportStatusRegion = () => {
        const payload = { type: "ai-phone-status-region", version: 1, contract: draftContract, renderHtml: draftRender, previewRaw: statusPreviewRaw };
        void downloadFile(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }), "自定义状态栏.json");
    };
    const importStatusRegion = (file: File) => {
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const parsed = JSON.parse(String(reader.result || "")) as Record<string, unknown>;
                const contract = typeof parsed.contract === "string" ? parsed.contract : "";
                const renderHtml = typeof parsed.renderHtml === "string" ? parsed.renderHtml : "";
                if (!contract && !renderHtml) throw new Error("empty");
                setDraftContract(contract);
                setDraftRender(renderHtml);
                if (typeof parsed.previewRaw === "string" && parsed.previewRaw) setStatusPreviewRaw(parsed.previewRaw);
                setPreviewHtml(renderHtml);
            } catch {
                alert("导入失败：不是有效的状态栏配置文件");
            }
        };
        reader.readAsText(file);
    };
    const statusPresetSupported = useMemo(() => {
        if (session.isGroup) return false;
        try {
            const slot = resolveBinding(loadBindingConfig(), session.contactId, "chat");
            const presets = loadPresets();
            const preset = (slot.presetId ? presets.find(item => item.id === slot.presetId) : null) ?? presets.find(item => item.builtIn) ?? null;
            return !!preset && presetSupportsStatusRegion(preset.prompts.map(item => item.content));
        } catch { return false; }
    }, [session.isGroup, session.contactId]);
    const saveStatusRegion = (next: StatusRegionConfig) => {
        if (session.isGroup && next.mode !== "off") setGroupStatusLastMode(next.mode);
        setStatusRegion(next);
        saveStatusRegionConfig(session.id, next);
        setStatusUsesGlobal(!session.isGroup && !hasOwnStatusRegionConfig(session.id));
    };
    // 小卷的状态栏工具写入后广播，这里同步刷新——否则本页状态只在挂载时初始化一次，
    // 面板开着的时候被写入就会停在旧值，表现为「后台写了、前台看不到」。
    // 弹窗正开着时连草稿一起换掉，用户看到的就是小卷刚写的那份，可继续手改。
    useEffect(() => {
        const onExternalWrite = (event: Event) => {
            const detail = (event as CustomEvent<{ sessionId?: string }>).detail;
            const globalChange = detail?.sessionId === GLOBAL_CHAT_STATUS_REGION_ID;
            if (globalChange && (session.isGroup || hasOwnStatusRegionConfig(session.id))) return;
            if (!globalChange && detail?.sessionId && detail.sessionId !== session.id) return;
            const next = getStatusRegionConfig(session.id, !session.isGroup);
            if (session.isGroup && next.mode !== "off") setGroupStatusLastMode(next.mode);
            setStatusRegion(next);
            setStatusUsesGlobal(!session.isGroup && !hasOwnStatusRegionConfig(session.id));
            if (showStatusRegionDialog && !globalChange) {
                setDraftContract(next.contract || STATUS_REGION_STARTER_CONTRACT);
                setDraftRender(next.renderHtml || STATUS_REGION_STARTER_RENDER);
                setStatusPreviewRaw(next.previewRaw || STATUS_REGION_STARTER_PREVIEW);
                setPreviewHtml("");
            }
        };
        window.addEventListener(STATUS_REGION_UPDATED_EVENT, onExternalWrite);
        return () => window.removeEventListener(STATUS_REGION_UPDATED_EVENT, onExternalWrite);
    }, [session.id, session.isGroup, showStatusRegionDialog]);
    const openStatusRegionDialog = () => {
        setDraftContract(statusRegion.contract || STATUS_REGION_STARTER_CONTRACT);
        setDraftRender(statusRegion.renderHtml || STATUS_REGION_STARTER_RENDER);
        // 示例数据跟着契约走：小卷写入时会一并给出，否则内置样例的字段对不上新契约
        setStatusPreviewRaw(statusRegion.previewRaw || STATUS_REGION_STARTER_PREVIEW);
        setPreviewHtml("");
        setShowStatusRegionDialog(true);
    };
    const [visionImagePromptLimit, setVisionImagePromptLimit] = useState(() => resolveVisionImagePromptLimit(session));
    const [visionImageLimitDraft, setVisionImageLimitDraft] = useState<string | null>(null);
    const [visionLimitUsesGlobal, setVisionLimitUsesGlobal] = useState(session.visionImagePromptLimitUsesGlobal !== false);
    useEffect(() => {
        if (!visionLimitUsesGlobal) return;
        const refresh = () => setVisionImagePromptLimit(resolveVisionImagePromptLimit(session));
        window.addEventListener(CHAT_APP_SETTINGS_UPDATED_EVENT, refresh);
        return () => window.removeEventListener(CHAT_APP_SETTINGS_UPDATED_EVENT, refresh);
    }, [session, visionLimitUsesGlobal]);
    const [bilingualTranslationEnabled, setBilingualTranslationEnabled] = useState(session.bilingualTranslationEnabled !== false);
    const [faceActions,setFaceActions]=useState(!!session.faceToFaceActions);
    const [faceColor,setFaceColor]=useState(session.faceToFaceActionColor||"");
    const [faceSize,setFaceSize]=useState(session.faceToFaceActionSize??100);
    const [facePrompt,setFacePrompt]=useState(session.faceToFaceActionPrompt||DEFAULT_FACE_TO_FACE_ACTION_PROMPT);
    const [offlineSummaryRetry, setOfflineSummaryRetry] = useState(session.offlineSummaryRetry !== false);
    const [collapseBilingualTranslation, setCollapseBilingualTranslation] = useState(session.collapseBilingualTranslation !== false);
    const [discardInvalidStickers, setDiscardInvalidStickers] = useState(session.discardInvalidStickers === true);
    // 流式生成：按会话区分（线上/线下），存 ChatSession 字段，默认关
    const [streamOnline, setStreamOnline] = useState(session.streamOnline === true);
    const [streamOffline, setStreamOffline] = useState(session.streamOffline === true);

    const defaultBilingualPrompt = session.isGroup ? DEFAULT_GROUP_CHAT_BILINGUAL_PROMPT : DEFAULT_CHAT_BILINGUAL_PROMPT;
    const defaultOfflineBilingualPrompt = session.isGroup ? DEFAULT_GROUP_OFFLINE_CHAT_BILINGUAL_PROMPT : DEFAULT_OFFLINE_CHAT_BILINGUAL_PROMPT;
    const [bilingualTranslationPrompt, setBilingualTranslationPrompt] = useState(session.bilingualTranslationPrompt || defaultBilingualPrompt);
    const [bilingualPromptDraft, setBilingualPromptDraft] = useState(session.bilingualTranslationPrompt || defaultBilingualPrompt);
    const [offlineBilingualTranslationPrompt, setOfflineBilingualTranslationPrompt] = useState(session.offlineBilingualTranslationPrompt || defaultOfflineBilingualPrompt);
    const [offlineBilingualPromptDraft, setOfflineBilingualPromptDraft] = useState(session.offlineBilingualTranslationPrompt || defaultOfflineBilingualPrompt);
    const [customCSS, setCustomCSS] = useState(() => {
        const latest = getChatDirectory().sessions.find(s => s.id === session.id);
        return (latest ?? session).customCSS ?? "";
    });

    const [showConfirmClear, setShowConfirmClear] = useState(false);
    const [showConfirmClearOffline, setShowConfirmClearOffline] = useState(false);
    const [showConfirmClearTools, setShowConfirmClearTools] = useState(false);
    const [showConfirmDeleteSession, setShowConfirmDeleteSession] = useState(false);
    const [showConfirmDelete, setShowConfirmDelete] = useState(false);
    const [editingAlias, setEditingAlias] = useState(false);
    const [editingGroupIntroduction, setEditingGroupIntroduction] = useState(false);
    const [groupIntroductionDraft, setGroupIntroductionDraft] = useState(session.groupIntroduction || "");
    const [editingBilingualPrompt, setEditingBilingualPrompt] = useState(false);
    const [editingCSS, setEditingCSS] = useState(false);
    useEffect(() => {
        if (editingCSS) return;
        const sync = (event: Event) => {
            const detail = (event as CustomEvent).detail;
            if (detail?.sessionId === session.id) setCustomCSS(detail.css ?? "");
        };
        window.addEventListener("chat-session-css-updated", sync);
        return () => window.removeEventListener("chat-session-css-updated", sync);
    }, [editingCSS, session.id]);
    const [showScreenEffects, setShowScreenEffects] = useState(false);
    const [showOfflineSearch, setShowOfflineSearch] = useState(false);
    const [showSearch, setShowSearch] = useState(false);
    // TA 的电脑：翻看角色云端电脑（连接了角色电脑才显示入口）
    const [showComputer, setShowComputer] = useState(false);
    const [showCallArchives, setShowCallArchives] = useState(false);
    const [autoArchiveCall, setAutoArchiveCall] = useState(() => isAutoCallArchive(session.id));
    useEffect(() => setAutoArchiveCall(isAutoCallArchive(session.id)), [session.id]);
    const [searchQuery, setSearchQuery] = useState("");
    const [submittedSearchQuery, setSubmittedSearchQuery] = useState("");
    const [searchHistoryMessages, setSearchHistoryMessages] = useState<ChatMessage[]>([]);
    const [searchHasMore, setSearchHasMore] = useState(false);
    const [searchResults, setSearchResults] = useState<ChatMessage[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const searchRunRef = useRef(0);
    const [searchHasOlderResults, setSearchHasOlderResults] = useState(false);
    const searchBodyRef = useRef<HTMLDivElement>(null);
    const searchCursorRef = useRef<{ messages: ChatMessage[]; needle: string; nextStart: number | undefined } | null>(null);
    useEffect(() => () => {
        searchRunRef.current += 1;
        searchCursorRef.current = null;
    }, [session.id]);
    const chatRecordImportRef = useRef<HTMLInputElement | null>(null);
    const [chatTransferBusy, setChatTransferBusy] = useState(false);
    const [chatTransferStatus, setChatTransferStatus] = useState<{ success: boolean; message: string } | null>(null);
    const [showAvatarDialog, setShowAvatarDialog] = useState(false);
    const [editingGroupNicknameKey, setEditingGroupNicknameKey] = useState<string | null>(null);
    const [groupNicknameDraft, setGroupNicknameDraft] = useState("");
    const groupAvatarInputRef = useRef<HTMLInputElement | null>(null);
    const [allowCharacterTakeout, setAllowCharacterTakeout] = useState(session.allowCharacterTakeout === true);
    const [userTakeoutLocation, setUserTakeoutLocation] = useState(session.userTakeoutLocation || "");
    const [characterTakeoutLocation, setCharacterTakeoutLocation] = useState(session.characterTakeoutLocation || "");
    const [showTakeoutLocations, setShowTakeoutLocations] = useState(false);
    const [chatProfileName, setChatProfileName] = useState(() => getChatCharacterProfile(session.contactId)?.displayName || "");
    const [, setAvatarRevision] = useState(0);
    const ownAvatarInputRef = useRef<HTMLInputElement | null>(null);
    const characterAvatarInputRef = useRef<HTMLInputElement | null>(null);

    const loadSearchHistoryWindow = (count = CHAT_INITIAL_VISIBLE_MESSAGE_COUNT) => {
        const visibleMessages = loadChatMessages(session.id).filter(isSearchVisibleMessage);
        const nextCount = Math.min(Math.max(count, CHAT_INITIAL_VISIBLE_MESSAGE_COUNT), visibleMessages.length);
        setSearchHistoryMessages(visibleMessages.slice(-nextCount).reverse());
        setSearchHasMore(nextCount < visibleMessages.length);
    };

    const openSearchPanel = () => {
        searchRunRef.current += 1;
        searchCursorRef.current = null;
        setSearchHasOlderResults(false);
        setSearchQuery("");
        setSubmittedSearchQuery("");
        setSearchResults([]);
        setIsSearching(false);
        loadSearchHistoryWindow();
        setShowSearch(true);
    };

    const closeSearchPanel = () => {
        searchRunRef.current += 1;
        searchCursorRef.current = null;
        setSearchHasOlderResults(false);
        setShowSearch(false);
        setSearchQuery("");
        setSubmittedSearchQuery("");
        setSearchResults([]);
        setSearchHistoryMessages([]);
        setSearchHasMore(false);
        setIsSearching(false);
    };

    const loadMoreSearchHistory = () => {
        const visibleMessages = loadChatMessages(session.id).filter(isSearchVisibleMessage);
        const nextCount = Math.min(searchHistoryMessages.length + CHAT_LOAD_MORE_MESSAGE_COUNT, visibleMessages.length);
        setSearchHistoryMessages(visibleMessages.slice(-nextCount).reverse());
        setSearchHasMore(nextCount < visibleMessages.length);
    };

    const scanSearchBatch = (cursor: NonNullable<typeof searchCursorRef.current>, start: number, runId: number, append: boolean) => {
        const results: ChatMessage[] = [];
        let index = start;
        let nextStart: number | undefined;

        const scanChunk = () => {
            if (searchRunRef.current !== runId) return;
            const stop = Math.max(-1, index - SEARCH_SCAN_CHUNK_SIZE);
            for (; index > stop; index -= 1) {
                const msg = cursor.messages[index];
                if (!isSearchVisibleMessage(msg)) continue;
                const haystack = getSearchHaystack(msg);
                if (!haystack || !haystack.toLowerCase().includes(cursor.needle)) continue;
                if (results.length === SEARCH_RESULTS_PER_BATCH) {
                    // Save the first match for the next tap without adding it yet.
                    nextStart = index;
                    break;
                }
                results.push(msg);
            }

            if (nextStart !== undefined || index < 0) {
                cursor.nextStart = nextStart;
                setSearchResults(previous => append ? [...previous, ...results] : results);
                setSearchHasOlderResults(nextStart !== undefined);
                setIsSearching(false);
                if (!append && searchBodyRef.current) searchBodyRef.current.scrollTop = 0;
                return;
            }

            window.setTimeout(scanChunk, 0);
        };
        scanChunk();
    };

    const runSearch = () => {
        const rawQuery = searchQuery.trim();
        const runId = ++searchRunRef.current;
        searchCursorRef.current = null;
        setSubmittedSearchQuery(rawQuery);
        setSearchHasOlderResults(false);
        setSearchResults([]);

        if (!rawQuery) {
            setIsSearching(false);
            loadSearchHistoryWindow();
            return;
        }

        setIsSearching(true);
        window.setTimeout(() => {
            if (searchRunRef.current !== runId) return;
            const messages = loadChatMessages(session.id);
            const cursor = { messages, needle: rawQuery.toLowerCase(), nextStart: undefined };
            searchCursorRef.current = cursor;
            scanSearchBatch(cursor, messages.length - 1, runId, false);
        }, 0);
    };

    const loadMoreSearchResults = () => {
        const cursor = searchCursorRef.current;
        if (!cursor || isSearching || cursor.nextStart === undefined) return;
        const start = cursor.nextStart;
        cursor.nextStart = undefined;
        const runId = ++searchRunRef.current;
        setIsSearching(true);
        window.setTimeout(() => scanSearchBatch(cursor, start, runId, true), 0);
    };

    const [groupName, setGroupName] = useState(session.groupName || "");

    const characters = loadCharacters();
    const character = characters.find(c => c.id === session.contactId);
    const chatProfile = !session.isGroup && character ? getChatCharacterProfile(character.id) : null;
    const chatDisplayName = character ? resolveChatCharacterDisplayName(character) : `User_${session.contactId.slice(-4)}`;
    const chatAvatar = character ? resolveChatCharacterAvatar(character) : null;

    const characterName = session.isGroup
        ? (groupName || session.groupName || "群聊")
        : (alias || chatDisplayName || `User_${session.contactId.slice(-4)}`);

    const exportChatRecords = async () => {
        if (chatTransferBusy) return;
        setChatTransferBusy(true);
        setChatTransferStatus(null);
        try {
            const blob = await createChatRecordExport(session, characterName);
            const safeName = characterName.replace(/[\\/:*?"<>|]+/g, "-").slice(0, 40) || "聊天";
            await downloadFile(blob, `Float-${safeName}-聊天记录.json`);
            setChatTransferStatus({ success: true, message: `已导出 ${loadChatMessages(session.id).length} 条消息。` });
        } catch (error) {
            setChatTransferStatus({ success: false, message: error instanceof Error ? error.message : "导出失败" });
        } finally {
            setChatTransferBusy(false);
        }
    };

    const importChatRecords = async (file: File) => {
        if (chatTransferBusy) return;
        setChatTransferBusy(true);
        setChatTransferStatus(null);
        try {
            const result = await importChatRecordFile(file, session);
            setChatTransferStatus({
                success: true,
                message: `已导入 ${result.inserted} 条消息，恢复 ${result.mediaRestored} 个媒体文件${result.skipped ? `，跳过 ${result.skipped} 条重复或无效记录` : ""}。`,
            });
        } catch (error) {
            setChatTransferStatus({ success: false, message: error instanceof Error ? error.message : "导入失败" });
        } finally {
            setChatTransferBusy(false);
            if (chatRecordImportRef.current) chatRecordImportRef.current.value = "";
        }
    };

    // Group members
    const groupChars = session.isGroup
        ? (session.participantIds || []).map(id => characters.find(c => c.id === id)).filter(Boolean)
        : [];
    const userIdentity = resolveUserIdentity(session.isGroup ? undefined : session.contactId, session.isGroup ? "group_chat" : "chat");
    const effectiveUserAvatar = resolveChatUserAvatar(session, userIdentity?.avatarUrl);
    const [notifyAvatarChange, setNotifyAvatarChange] = useState(session.notifyCharacterOnUserAvatarChange !== false);

    const updateGroupAvatar = async (file: File) => {
        try {
            const avatar = await fileToAvatarDataUrl(file);
            updateSession({ groupAvatar: avatar });
            setAvatarRevision(value => value + 1);
        } catch { alert("群头像图片处理失败，请换一张图片重试"); }
    };

    const updateOwnAvatar = async (file: File) => {
        const avatarUrl = await fileToAvatarDataUrl(file);
        updateSession({ userAvatarOverride: avatarUrl });
        if (notifyAvatarChange) {
            pushChatMessage({
                sessionId: session.id,
                role: "system",
                content: `${userIdentity?.name || "user"}更新了头像`,
                mediaType: "system_instruction",
            });
        }
        setAvatarRevision(value => value + 1);
    };

    const updateCharacterAvatar = async (file: File) => {
        const avatarUrl = await fileToAvatarDataUrl(file);
        updateChatCharacterProfile(session.contactId, { avatarUrl });
        setAvatarRevision(value => value + 1);
    };

    const handleAvatarInput = async (event: React.ChangeEvent<HTMLInputElement>, action: "own" | "character") => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        try {
            if (action === "own") await updateOwnAvatar(file);
            else await updateCharacterAvatar(file);
        } catch (error) {
            console.error("Failed to update avatar", error);
            alert("头像图片处理失败，请换一张图片重试");
        }
    };

    // ── Group member management ──
    const [, setRosterVersion] = useState(0); // bump to re-render after admin actions
    const [memberActionKey, setMemberActionKey] = useState<string | null>(null);
    const [mutePickerKey, setMutePickerKey] = useState<string | null>(null);
    const [showInvitePicker, setShowInvitePicker] = useState(false);
    const [allowAdminOnUser, setAllowAdminOnUser] = useState(session.allowAdminActionsOnUser === true);
    if (session.isGroup) pruneExpiredGroupMutes(session);
    const userName = userIdentity?.name || "用户";
    const ownerKey = session.isGroup ? getGroupOwnerKey(session) : "";
    const roleLabel = (key: string): string => {
        const role = getGroupRole(session, key);
        return role === "owner" ? "群主" : role === "admin" ? "管理员" : "";
    };
    type MemberEntry = { key: string; name: string; avatar?: string; muteMs: number };
    const memberEntries: MemberEntry[] = session.isGroup
        ? [
            ...(session.isSpectator ? [] : [{
                key: GROUP_SELF_KEY,
                name: `${groupMemberName(session, GROUP_SELF_KEY, null, userName)}（我）`,
                avatar: effectiveUserAvatar || undefined,
                muteMs: getGroupMuteRemainingMs(session, GROUP_SELF_KEY),
            }]),
            ...groupChars.map(c => ({
                key: c!.id,
                name: groupMemberName(session, c!.id, c),
                avatar: groupMemberAvatar(c) || undefined,
                muteMs: getGroupMuteRemainingMs(session, c!.id),
            })),
        ]
        : [];
    const memberActionsFor = (key: string): { action: GroupAdminAction; label: string; danger?: boolean }[] => {
        if (!session.isGroup || session.isSpectator) return [];
        const items: { action: GroupAdminAction; label: string; danger?: boolean }[] = [];
        if (canGroupAdminAct(session, GROUP_SELF_KEY, "transfer_owner", key)) items.push({ action: "transfer_owner", label: "转让群主" });
        if (canGroupAdminAct(session, GROUP_SELF_KEY, "set_admin", key)) items.push({ action: "set_admin", label: "设为管理员" });
        if (canGroupAdminAct(session, GROUP_SELF_KEY, "unset_admin", key)) items.push({ action: "unset_admin", label: "取消管理员" });
        if (canGroupAdminAct(session, GROUP_SELF_KEY, "mute", key)) items.push({ action: "mute", label: "禁言" });
        if (canGroupAdminAct(session, GROUP_SELF_KEY, "unmute", key)) items.push({ action: "unmute", label: "解除禁言" });
        if (canGroupAdminAct(session, GROUP_SELF_KEY, "kick", key)) items.push({ action: "kick", label: "移出群聊", danger: true });
        return items;
    };
    const openGroupNickname = (key: string) => {
        if (!canSetGroupNickname(session, GROUP_SELF_KEY, key)) return;
        setGroupNicknameDraft(session.groupNicknames?.[key] || "");
        setMemberActionKey(null);
        setEditingGroupNicknameKey(key);
    };
    const saveGroupNickname = () => {
        if (!editingGroupNicknameKey || !canSetGroupNickname(session, GROUP_SELF_KEY, editingGroupNicknameKey)) return;
        const updated = { ...session.groupNicknames };
        const nickname = Array.from(groupNicknameDraft.trim()).slice(0, 24).join("");
        if (nickname) updated[editingGroupNicknameKey] = nickname;
        else delete updated[editingGroupNicknameKey];
        updateSession({ groupNicknames: updated });
        setEditingGroupNicknameKey(null);
        setRosterVersion(value => value + 1);
    };
    const pushAdminNotice = (action: GroupAdminAction, actorName: string, targetKey: string, muteMinutes?: number) => {
        const targetName = getGroupMemberDisplayName(targetKey, userName);
        // role 用 user（操作人是用户本人）：与 AI 侧 assistant 动作消息对称，
        // UI 仍按系统通知渲染，进历史时还原为 [A将B移出了群聊] 协议格式
        pushChatMessage({
            sessionId: session.id,
            role: "user",
            content: buildGroupAdminNoticeText(action, actorName, targetName, muteMinutes),
            mediaType: "group_admin_notice",
            mediaData: {
                adminAction: action,
                adminActorName: actorName,
                adminTargetName: targetName,
                ...(action === "mute" ? { adminMuteMinutes: muteMinutes || 10 } : {}),
            },
        });
    };
    const performAdminAction = (action: GroupAdminAction, targetKey: string, muteMinutes?: number) => {
        if (!canGroupAdminAct(session, GROUP_SELF_KEY, action, targetKey)) return;
        applyGroupAdminAction(session, action, GROUP_SELF_KEY, targetKey, muteMinutes);
        pushAdminNotice(action, userName, targetKey, muteMinutes);
        setMemberActionKey(null);
        setMutePickerKey(null);
        setShowInvitePicker(false);
        setRosterVersion(v => v + 1);
    };
    // 上帝按钮：不走权限矩阵，防止用户把自己锁死
    const reclaimOwnership = () => {
        const updates: Partial<ChatSession> = { groupOwnerId: GROUP_SELF_KEY };
        const sessions = loadChatSessions();
        const idx = sessions.findIndex(s => s.id === session.id);
        if (idx !== -1) {
            sessions[idx] = { ...sessions[idx], ...updates };
            saveChatSessions(sessions);
        }
        Object.assign(session, updates);
        pushChatMessage({
            sessionId: session.id,
            role: "user",
            content: `${userName}收回了群主身份`,
            mediaType: "group_admin_notice",
            mediaData: { adminAction: "transfer_owner", adminActorName: userName, adminTargetName: userName },
        });
        setRosterVersion(v => v + 1);
    };
    const inviteCandidates = session.isGroup
        ? loadChatContacts()
            .map(c => characters.find(ch => ch.id === c.characterId))
            .filter((c): c is NonNullable<typeof c> => Boolean(c && !(session.participantIds || []).includes(c.id)))
        : [];
    const canInvite = session.isGroup && !session.isSpectator
        && getGroupRole(session, GROUP_SELF_KEY) !== "member";
    const MUTE_DURATION_OPTIONS = [10, 60, 720, 1440, 4320];

    const updateSession = (updates: Partial<ChatSession>) => {
        const sessions = loadChatSessions();
        const sessIdx = sessions.findIndex(s => s.id === session.id);
        if (sessIdx !== -1) {
            sessions[sessIdx] = { ...sessions[sessIdx], ...updates };
            saveChatSessions(sessions);
            Object.assign(session, updates);
        }
    };

    const requestCharacterRemark = async () => {
        if (refreshingCharacterRemark || session.isGroup) return;
        setRefreshingCharacterRemark(true);
        try {
            const charLabel = character?.name || characterName;
            const userLabel = userIdentity?.name || "用户";
            const slot = resolveBinding(loadBindingConfig(), session.contactId, "chat");
            const config = loadApiConfigs().find(item => item.id === slot.apiConfigId);
            if (!config) throw new Error(`请先给${charLabel}绑定聊天 API`);

            const presets = loadPresets();
            const preset = (slot.presetId ? presets.find(item => item.id === slot.presetId) : null)
                ?? presets.find(item => item.builtIn)
                ?? null;
            const recentMessages = loadChatMessages(session.id)
                .filter(msg => !msg.isRetracted && (msg.role === "user" || msg.role === "assistant"))
                .slice(-30);
            const historyMessages: Parameters<typeof sendLLMRequest>[2] = recentMessages.map(msg => ({
                role: msg.role === "user" ? "user" : "assistant",
                content: msg.content?.trim() || getChatMessagePreview(msg),
            }));
            const promptMessages: Parameters<typeof sendLLMRequest>[2] = [
                {
                    role: "system",
                    content: `你是${charLabel}。\n\n【角色人设】\n${character?.persona?.trim() || "未填写"}`,
                },
                ...historyMessages,
                {
                    role: "user",
                    content: `请结合你的人设、以上最近30条聊天记录和当前关系，给${userLabel}设置一个不超过20字的私聊备注。只输出备注内容，不要解释，不要模拟聊天，不要输出标签。\n${CHARACTER_REMARK_LANGUAGE_INSTRUCTION}`,
                },
            ];
            const rawRemark = await sendLLMRequest(
                config,
                preset,
                promptMessages,
                [],
                { characterName: charLabel, userName: userLabel },
                { skipOutputRegex: true, appId: "chat-remark", debugSessionId: session.id },
            );
            const unwrappedRemark = rawRemark
                .trim()
                .replace(/^\[给用户备注[:：]\s*([\s\S]*?)\]$/, "$1")
                .replace(/^[“\"']|[”\"']$/g, "")
                .split(/\r?\n/, 1)[0]
                .trim();
            const nextRemark = Array.from(unwrappedRemark).slice(0, 20).join("");
            if (!nextRemark) throw new Error("AI 没有生成有效备注，请重试");

            const updatedAt = new Date().toISOString();
            updateSession({
                characterRemarkForUser: nextRemark,
                characterRemarkForUserUpdatedAt: updatedAt,
            });
            setCharacterRemarkForUser(nextRemark);
            window.dispatchEvent(new CustomEvent("chat-character-remark-updated", { detail: { sessionId: session.id } }));
        } catch (error) {
            alert(error instanceof Error ? error.message : "生成备注失败，请重试");
        } finally {
            setRefreshingCharacterRemark(false);
        }
    };

    // 仿真拉黑：写成明确的私聊系统事件，直接进入该角色的短期记忆。
    // 只做本地消息落库，不额外请求 AI。
    const handleToggleBlacklist = (blocked: boolean) => {
        setIsBlacklisted(blocked);
        updateSession({ isBlacklisted: blocked });

        const charLabel = character?.name || characterName;
        const userLabel = userIdentity?.name || "用户";
        const occurredAt = new Date();
        const padTimePart = (value: number) => String(value).padStart(2, "0");
        const occurredAtText = `${occurredAt.getFullYear()}-${padTimePart(occurredAt.getMonth() + 1)}-${padTimePart(occurredAt.getDate())} ${padTimePart(occurredAt.getHours())}:${padTimePart(occurredAt.getMinutes())}:${padTimePart(occurredAt.getSeconds())}`;
        const eventContent = blocked
            ? `私聊：时间：${occurredAtText}；${userLabel}把${charLabel}私聊拉黑了，${charLabel}发出的消息会被拒收`
            : `私聊：时间：${occurredAtText}；${userLabel}解除了对${charLabel}的私聊拉黑，${charLabel}发出的消息恢复正常接收`;

        pushChatMessage({
            sessionId: session.id,
            role: "system",
            content: eventContent,
            mediaData: {
                blacklistEvent: blocked ? "block" : "unblock",
                blacklistCharacterName: charLabel,
                blacklistUserName: userLabel,
            },
        });

        if (blocked) {
            const sms = loadSms();
            if (sms.realNumber.trim() && sms.threads.some(thread => thread.characterId === session.contactId && thread.identityId === "real" && thread.blockedByMe)) {
                sms.lastAutoAt[session.contactId] = 0;
                sms.contactAttempts[session.contactId] = 0;
                saveSms(sms);
            }
            // Chat reconnect and SMS are parallel options: the AI may send a friend
            // request, stay quiet, or later reach the user through native SMS.
            triggerBlacklistReaction(session.contactId).catch(() => {});
        } else {
            clearRequestsForCharacter(session.contactId);
            dispatchFriendRequestUpdated();
        }
    };

    const handleClearHistory = () => {
        if (isChatWalletSessionCommitBusy(session.id)) { alert("重回结算中，请稍后再试"); return; }
        try { clearChatSessionMessages(session.id); }
        catch (error) { alert(error instanceof Error ? error.message : "聊天记录未清空，请重试"); return; }
        setShowConfirmClear(false);
    };

    const handleClearOfflineHistory = () => {
        if (offlineHistoryBusy) return;
        clearChatOfflineTurns(session.id);
        onOfflineHistoryCleared?.();
        setShowConfirmClearOffline(false);
    };

    const handleClearToolHistory = () => {
        if (isChatWalletSessionCommitBusy(session.id)) { alert("重回结算中，请稍后再试"); return; }
        clearChatSessionToolHistory(session.id);
        onToolHistoryCleared?.();
        setShowConfirmClearTools(false);
    };

    const handleDeleteSession = () => {
        if (isChatWalletSessionCommitBusy(session.id)) { alert("重回结算中，请稍后再试"); return; }
        if (offlineHistoryBusy) return;
        try { removeChatSessionCompletely(session.id); }
        catch (error) { alert(error instanceof Error ? error.message : "会话未删除，请重试"); return; }
        setShowConfirmDeleteSession(false);
        onSessionDeleted?.();
    };

    const updateVisionImagePromptLimit = (value: unknown) => {
        const next = normalizeVisionImagePromptLimit(value);
        setVisionImagePromptLimit(next);
        setVisionLimitUsesGlobal(false);
        updateSession({ visionImagePromptLimit: next, visionImagePromptLimitUsesGlobal: false });
    };

    const openBilingualPromptEditor = () => {
        setBilingualPromptDraft(bilingualTranslationPrompt || defaultBilingualPrompt);
        setOfflineBilingualPromptDraft(offlineBilingualTranslationPrompt || defaultOfflineBilingualPrompt);
        setEditingBilingualPrompt(true);
    };

    const saveBilingualPromptDraft = () => {
        setBilingualTranslationPrompt(bilingualPromptDraft);
        setOfflineBilingualTranslationPrompt(offlineBilingualPromptDraft);
        updateSession({
            bilingualTranslationPrompt: bilingualPromptDraft,
            offlineBilingualTranslationPrompt: offlineBilingualPromptDraft,
        });
        setEditingBilingualPrompt(false);
    };

    const handleImageUpload = async (
        e: React.ChangeEvent<HTMLInputElement>,
        setter: React.Dispatch<React.SetStateAction<string>>,
        key: keyof ChatSession
    ) => {
        const file = e.target.files?.[0];
        if (!file) return;

        try {
            const { saveChatImageToIndexedDB } = await import("@/lib/chat-asset-storage");
            const id = await saveChatImageToIndexedDB(file);
            setter(id);
            updateSession({ [key]: id });
        } catch (error) {
            console.error("Failed to save image", error);
            alert("图片保存失败，请重试");
        }
    };

    // Group video: per-participant background upload
    const [groupVideoBgs, setGroupVideoBgs] = useState<Record<string, string>>(session.groupVideoBackgrounds || {});
    const handleGroupVideoBgUpload = async (e: React.ChangeEvent<HTMLInputElement>, participantKey: string) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const { saveChatImageToIndexedDB } = await import("@/lib/chat-asset-storage");
            const id = await saveChatImageToIndexedDB(file);
            const updated = { ...groupVideoBgs, [participantKey]: id };
            setGroupVideoBgs(updated);
            updateSession({ groupVideoBackgrounds: updated });
        } catch {
            alert("图片保存失败，请重试");
        }
    };

    const jumpToSearchMessage = (messageId: string) => {
        if (onJumpToMessage) {
            onJumpToMessage(messageId);
        }
        closeSearchPanel();
        onClose();
    };

    const renderSearchMessage = (msg: ChatMessage) => {
        const resultRole = getSearchResultRole(msg);
        const senderChar = session.isGroup && msg.senderCharacterId
            ? characters.find(c => c.id === msg.senderCharacterId) || character
            : character;
        const senderName = msg.role === "user"
            ? "我"
            : (session.isGroup ? (msg.senderName || senderChar?.name || characterName) : characterName);
        const isSystemMessage = resultRole === "system";
        const isStandaloneHtmlPreview = !msg.mediaType && isStandaloneHtmlPreviewContent(msg.content);
        const isMediaBubble = (msg.mediaType && SEARCH_MEDIA_BUBBLE_TYPES.has(msg.mediaType)) || isStandaloneHtmlPreview;
        const bubbleRole = msg.role === "user" ? "user" : "assistant";

        return (
            <div key={msg.id} className="flex flex-col gap-2">
                <div className="flex justify-center">
                    <span className="chat-sys-msg py-[2px] px-2 rounded select-none">
                        {new Date(msg.createdAt).toLocaleString(undefined, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </span>
                </div>
                {isSystemMessage ? (
                    <div className="chat-msg-wrapper" data-role="system">
                        <div
                            role="button"
                            tabIndex={0}
                            className="chat-sys-msg relative cursor-pointer"
                            onClick={() => jumpToSearchMessage(msg.id)}
                            onKeyDown={e => {
                                if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    jumpToSearchMessage(msg.id);
                                }
                            }}
                        >
                            {msg.mediaType === "poke"
                                ? <MessageBubble msg={msg} charName={senderChar?.name} userName={userIdentity?.name || "你"} characterId={msg.senderCharacterId || session.contactId} />
                                : getSearchResultText(msg)}
                        </div>
                    </div>
                ) : (
                    <div className="chat-msg-wrapper" data-role={resultRole}>
                        {resultRole === "assistant" && (
                            <div data-chat-avatar className="chat-msg-avatar w-[40px] h-[40px] rounded-[20px] bg-[var(--c-page-body-bg)] shrink-0 flex items-center justify-center overflow-hidden">
                                {senderChar?.avatar ? (
                                    <img src={senderChar.avatar} className="w-full h-full object-cover" alt="" />
                                ) : (
                                    <ChatFallbackAvatar />
                                )}
                            </div>
                        )}
                        <div className={`chat-msg-content-wrap flex flex-col min-w-0 max-w-[70%] ${isStandaloneHtmlPreview ? "chat-msg-content-wrap-html" : ""}`}>
                            {session.isGroup && msg.role !== "user" && (
                                <span className="chat-group-sender-name">
                                    {senderName}
                                    {msg.senderCharacterId && (session.participantIds || []).includes(msg.senderCharacterId) && (() => {
                                        const role = getGroupRole(session, msg.senderCharacterId);
                                        if (role === "owner") return <span className="chat-role-badge chat-role-badge-owner">群主</span>;
                                        if (role === "admin") return <span className="chat-role-badge chat-role-badge-admin">管理员</span>;
                                        return null;
                                    })()}
                                </span>
                            )}
                            <div
                                role="button"
                                tabIndex={0}
                                onClick={() => jumpToSearchMessage(msg.id)}
                                onKeyDown={e => {
                                    if (e.key === "Enter" || e.key === " ") {
                                        e.preventDefault();
                                        jumpToSearchMessage(msg.id);
                                    }
                                }}
                                className={`chat-bubble-role-${bubbleRole} ${isMediaBubble ? "chat-bubble-media" : ""} ${isStandaloneHtmlPreview ? "chat-bubble-html-preview" : ""} ${msg.mediaType === "music_share" ? "chat-bubble-music-share" : ""} ${msg.mediaType === "gift" || msg.mediaType === "image" || isStandaloneHtmlPreview ? "rounded-none" : "rounded-md"} break-words relative cursor-pointer select-none`}
                                data-ui={bubbleRole === "user" ? "bubble-user" : "bubble-bot"}
                                data-msg-id={msg.id}
                            >
                                <MessageBubble
                                    msg={msg}
                                    charName={senderChar?.name}
                                    userName={userIdentity?.name || "你"}
                                    groupSize={session.isGroup ? (session.participantIds?.length || 0) + (session.isSpectator ? 0 : 1) : undefined}
                                    characterId={msg.senderCharacterId || session.contactId}
                                    defaultTranslationExpanded={session.collapseBilingualTranslation !== false ? false : true}
                                />
                            </div>
                        </div>
                        {resultRole === "user" && (
                            <div data-chat-avatar className="chat-msg-avatar w-[40px] h-[40px] rounded-[20px] bg-[var(--c-page-body-bg)] shrink-0 flex items-center justify-center overflow-hidden">
                                {effectiveUserAvatar ? (
                                    <img src={effectiveUserAvatar} alt="Me" className="w-full h-full object-cover rounded-[20px]" />
                                ) : (
                                    <ChatFallbackAvatar />
                                )}
                            </div>
                        )}
                    </div>
                )}
            </div>
        );
    };

    const searchMode = submittedSearchQuery.trim().length > 0;
    const displayedSearchMessages = searchMode ? searchResults : searchHistoryMessages;

    const searchRows = (
        <>
            <button className="menu-item" onClick={openSearchPanel}>
                <ChatInfoIcon icon={Search} color={BINDING_ACCENTS.api} />
                <div className="menu-label-group"><span className="menu-label">查找聊天记录</span></div>
                <div className="menu-right"><ChevronRight size={16} /></div>
            </button>
            {onOfflineJump && (
                <button className="menu-item" onClick={() => setShowOfflineSearch(true)}>
                    <ChatInfoIcon icon={Search} color={BINDING_ACCENTS.memory} />
                    <div className="menu-label-group"><span className="menu-label">查找线下记录</span></div>
                    <div className="menu-right"><ChevronRight size={16} /></div>
                </button>
            )}
        </>
    );
    const visionRow = (
        <>
            <div className="menu-item chat-vision-limit">
                <ChatInfoIcon icon={ImageIcon} color={BINDING_ACCENTS.api} />
                <div className="menu-label-group">
                    <span className="menu-label">传入最近图片数</span>
                    <span className="menu-desc">
                        传给模型的图片数 · {visionLimitUsesGlobal ? "跟随全局" : (
                            <button type="button" className="chat-vision-limit-reset" onClick={() => {
                                const next = normalizeVisionImagePromptLimit(loadChatAppSettings().globalVisionImagePromptLimit);
                                setVisionImagePromptLimit(next);
                                setVisionLimitUsesGlobal(true);
                                updateSession({ visionImagePromptLimitUsesGlobal: true });
                            }}>恢复全局</button>
                        )}
                    </span>
                </div>
                <div className="menu-right chat-vision-limit-stepper">
                    <button
                        type="button"
                        className="ui-btn ui-btn-ghost" aria-label="减少图片数"
                        onClick={() => updateVisionImagePromptLimit(visionImagePromptLimit - 1)}
                        disabled={visionImagePromptLimit <= 0}
                    >
                        -
                    </button>
                    <input
                        type="number"
                        min={0}
                        max={MAX_VISION_IMAGE_PROMPT_LIMIT}
                        value={visionImageLimitDraft ?? visionImagePromptLimit}
                        onChange={e => setVisionImageLimitDraft(e.currentTarget.value)}
                        onBlur={() => {
                            const draft = visionImageLimitDraft?.trim();
                            setVisionImageLimitDraft(null);
                            if (draft && Number.isFinite(Number(draft))) updateVisionImagePromptLimit(draft);
                        }}
                        onKeyDown={e => {
                            if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
                        }}
                        inputMode="numeric"
                        className="ui-input" aria-label="传入最近图片数"
                    />
                    <button
                        type="button"
                        className="ui-btn ui-btn-ghost" aria-label="增加图片数"
                        onClick={() => updateVisionImagePromptLimit(visionImagePromptLimit + 1)}
                        disabled={visionImagePromptLimit >= MAX_VISION_IMAGE_PROMPT_LIMIT}
                    >
                        +
                    </button>
                </div>
            </div>
        </>
    );
    const effectRow = (
        <>
            <button type="button" className="menu-item" onClick={() => setShowScreenEffects(true)}>
                <div className="menu-label-group"><span className="menu-label">全屏特效</span><span className="menu-desc">总开关、表情雨及内置特效；关闭后不会注入AI提示词</span></div>
                <div className="menu-right"><ChevronRight size={16} /></div>
            </button>
        </>
    );

    return (
        <ChatSettingsShell title="聊天信息" onBack={onClose} className="absolute inset-0 z-[100]">
            <ChatSettingsMenu className="page-menu chat-info-menu">
                {/* Basic Info & Search */}
                <ChatSettingsCluster>
                    <ChatSettingsGroup split title={session.isGroup ? "群资料" : "联系人资料"}>
                        <button className="menu-item" onClick={() => setEditingAlias(true)}>
                            <ChatInfoIcon icon={MessageSquare} color={CONTENT_APP_ACCENTS.chat} />
                            <div className="menu-label-group"><span className="menu-label">{session.isGroup ? "群聊名称" : "设置备注"}</span></div>
                            <div className="menu-right">
                                <span className="menu-desc mr-1">{session.isGroup ? (groupName || "未设置") : (alias || "无备注")}</span>
                                <ChevronRight size={16} />
                            </div>
                        </button>
                        {session.isGroup && <>
                            <button className="menu-item" onClick={() => groupAvatarInputRef.current?.click()}>
                                <ChatInfoIcon icon={Camera} color={BINDING_ACCENTS.preset} />
                                <div className="menu-label-group"><span className="menu-label">群头像</span><span className="menu-desc">从手机图片选择，仅用于当前群聊</span></div>
                                <div className="menu-right gap-2">
                                    {session.groupAvatar && <img src={session.groupAvatar} alt="群头像" className="h-8 w-8 rounded-[34%] object-cover" />}
                                    <ChevronRight size={16} />
                                </div>
                            </button>
                            <input ref={groupAvatarInputRef} type="file" accept="image/*" className="hidden" onChange={event => {
                                const file = event.target.files?.[0]; event.target.value = "";
                                if (file) void updateGroupAvatar(file);
                            }} />
                            {!session.isSpectator && <button className="menu-item" onClick={() => openGroupNickname(GROUP_SELF_KEY)}>
                                <ChatInfoIcon icon={Users} color={BINDING_ACCENTS.voice} />
                                <div className="menu-label-group"><span className="menu-label">我的群昵称</span><span className="menu-desc">仅在当前群聊显示</span></div>
                                <div className="menu-right"><span className="menu-desc mr-1">{session.groupNicknames?.self || "跟随 Chat 网名"}</span><ChevronRight size={16} /></div>
                            </button>}
                            <button className="menu-item" onClick={() => { setGroupIntroductionDraft(session.groupIntroduction || ""); setEditingGroupIntroduction(true); }}>
                                <ChatInfoIcon icon={MessageSquare} color={BINDING_ACCENTS.preset} />
                                <div className="menu-label-group">
                                    <span className="menu-label">群介绍</span>
                                    <span className="menu-desc">隐藏的长期补充指令，仅用于决定这个群怎么聊</span>
                                </div>
                                <div className="menu-right"><span className="menu-desc mr-1">{session.groupIntroduction?.trim() ? "已设置" : "未设置"}</span><ChevronRight size={16} /></div>
                            </button>
                        </>}
                        {!session.isGroup && (
                            <button className="menu-item" onClick={requestCharacterRemark} disabled={refreshingCharacterRemark}>
                                <ChatInfoIcon icon={UserPlus} color={BINDING_ACCENTS.preset} />
                                <div className="menu-label-group">
                                    <span className="menu-label">TA 给你的备注</span>
                                    <span className="menu-desc">由角色根据人设与最近聊天决定，不可手动修改</span>
                                </div>
                                <div className="menu-right gap-2">
                                    <span className="menu-desc mr-1">{characterRemarkForUser || "未设置"}</span>
                                    <RefreshCw size={15} className={refreshingCharacterRemark ? "animate-spin" : ""} />
                                </div>
                            </button>
                        )}
                        {!session.isGroup && (
                            <button className="menu-item" onClick={() => setShowAvatarDialog(true)}>
                                <ChatInfoIcon icon={Camera} color={BINDING_ACCENTS.preset} />
                                <div className="menu-label-group">
                                    <span className="menu-label">聊天资料</span>
                                    <span className="menu-desc">TA 的聊天昵称 / 头像与我的头像</span>
                                </div>
                                <div className="menu-right gap-1.5">
                                    <div className="h-7 w-7 overflow-hidden rounded-full bg-[var(--c-input)] ring-2 ring-[var(--c-card-bg)]">
                                        {effectiveUserAvatar ? <img src={effectiveUserAvatar} className="h-full w-full object-cover" alt="我的头像" /> : <ChatFallbackAvatar />}
                                    </div>
                                    <div className="-ml-3 h-7 w-7 overflow-hidden rounded-full bg-[var(--c-input)] ring-2 ring-[var(--c-card-bg)]">
                                        {chatAvatar ? <img src={chatAvatar} className="h-full w-full object-cover" alt="TA 的聊天头像" /> : <ChatFallbackAvatar />}
                                    </div>
                                    <ChevronRight size={16} />
                                </div>
                            </button>
                        )}
                        {!session.isGroup && <button className="menu-item" onClick={() => setShowTakeoutLocations(true)}>
                            <ChatInfoIcon icon={UtensilsCrossed} color={BINDING_ACCENTS.voice} />
                            <div className="menu-label-group"><span className="menu-label">TA 给我点外卖</span><span className="menu-desc">{allowCharacterTakeout ? `${userTakeoutLocation || "未填我的位置"} · ${characterTakeoutLocation || "未填 TA 的位置"}` : "关闭 · 设置双方位置后可开启"}</span></div>
                            <div className="menu-right"><span className="menu-desc mr-1">{allowCharacterTakeout ? "已开启" : "未开启"}</span><ChevronRight size={16} /></div>
                        </button>}
                    </ChatSettingsGroup>
                    <ChatSettingsGroup split title="通话与归档">
                        <button className="menu-item" onClick={() => setShowCallArchives(true)}>
                            <ChatInfoIcon icon={Phone} color={BINDING_ACCENTS.voice} />
                            <div className="menu-label-group"><span className="menu-label">通话记录</span><span className="menu-desc">语音／视频文字归档</span></div>
                            <div className="menu-right"><ChevronRight size={16} /></div>
                        </button>
                        <div className="menu-item call-archive-auto-setting">
                            <ChatInfoIcon icon={Archive} color={BINDING_ACCENTS.voice} />
                            <div className="menu-label-group">
                                <span className="menu-label">自动归档</span>
                                <span className="menu-desc">通话结束后自动保存文字，不保存声音或视频</span>
                            </div>
                            <div className="menu-right shrink-0">
                                <Toggle checked={autoArchiveCall} onChange={value => { setAutoArchiveCall(value); setAutoCallArchive(session.id, value); }} />
                            </div>
                        </div>
                    </ChatSettingsGroup>
                    {!ios && searchRows}
                    <ChatSettingsGroup split title="角色设备">
                        {!session.isGroup && isAgentComputerConfigured() && (
                            <button className="menu-item" onClick={() => setShowComputer(true)}>
                                <ChatInfoIcon icon={Laptop} color={BINDING_ACCENTS.memory} />
                                <div className="menu-label-group">
                                    <span className="menu-label">TA 的电脑</span>
                                    <span className="menu-desc">看看 TA 在自己电脑上存了什么</span>
                                </div>
                                <div className="menu-right"><ChevronRight size={16} /></div>
                            </button>
                        )}
                    </ChatSettingsGroup>
                </ChatSettingsCluster>

                <ChatSettingsGroup title="聊天记录">
                    {ios && searchRows}
                    <button className="menu-item" onClick={exportChatRecords} disabled={chatTransferBusy}>
                        <ChatInfoIcon icon={Download} color={BINDING_ACCENTS.preset} />
                        <div className="menu-label-group">
                            <span className="menu-label">导出聊天记录</span>
                            <span className="menu-desc">导出当前会话消息及本地媒体</span>
                        </div>
                    </button>
                    <button className="menu-item" onClick={() => chatRecordImportRef.current?.click()} disabled={chatTransferBusy}>
                        <ChatInfoIcon icon={Upload} color={BINDING_ACCENTS.worldBook} />
                        <div className="menu-label-group">
                            <span className="menu-label">导入聊天记录</span>
                            <span className="menu-desc">合并到当前会话，自动跳过重复消息</span>
                        </div>
                    </button>
                    <input
                        ref={chatRecordImportRef}
                        type="file"
                        accept="application/json,.json"
                        className="hidden"
                        onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void importChatRecords(file);
                        }}
                    />
                    {chatTransferStatus && (
                        <div className="chat-info-note-row chat-transfer-status" role="status" data-error={!chatTransferStatus.success || undefined}>
                            <span className="menu-desc">{chatTransferStatus.message}</span>
                        </div>
                    )}
                </ChatSettingsGroup>

                {/* Group member management */}
                {session.isGroup && (
                    <ChatSettingsGroup title="群成员与权限">
                        <div className="menu-item" style={{ cursor: "default" }}>
                            <ChatInfoIcon icon={Users} color={BINDING_ACCENTS.preset} />
                            <div className="menu-label-group">
                                <span className="menu-label">群成员管理</span>
                                <span className="menu-desc">
                                    {session.isSpectator
                                        ? "围观群：你不在群内，身份只读"
                                        : (getGroupRole(session, GROUP_SELF_KEY) === "member"
                                            ? "你是普通成员，没有管理权限"
                                            : "点击成员执行管理操作")}
                                </span>
                            </div>
                        </div>
                        {memberEntries.map(entry => {
                            const badge = roleLabel(entry.key);
                            const actionable = memberActionsFor(entry.key).length > 0 || canSetGroupNickname(session, GROUP_SELF_KEY, entry.key);
                            return (
                                <button
                                    key={entry.key}
                                    className="menu-item"
                                    style={{ paddingLeft: 72, ...(actionable ? {} : { cursor: "default" }) }}
                                    onClick={() => { if (actionable) setMemberActionKey(entry.key); }}
                                >
                                    <div className="w-[24px] h-[24px] rounded-full overflow-hidden bg-[var(--c-input)] shrink-0 flex items-center justify-center">
                                        {entry.avatar ? <img src={entry.avatar} className="w-full h-full object-cover" alt="" /> : <ChatFallbackAvatar />}
                                    </div>
                                    <div className="menu-label-group">
                                        <span className="menu-label">{entry.name}</span>
                                    {session.groupNicknames?.[entry.key] && <span className="menu-desc">群昵称 · {session.groupNicknames[entry.key]}</span>}
                                    {entry.muteMs > 0 && (
                                            <span className="menu-desc">禁言中 · 剩余{formatMuteRemainingLabel(entry.muteMs)}</span>
                                        )}
                                    </div>
                                    <div className="menu-right">
                                        {badge && <span className="menu-desc mr-1">{badge}</span>}
                                        {actionable && <ChevronRight size={14} />}
                                    </div>
                                </button>
                            );
                        })}
                        {canInvite && (
                            <button className="menu-item" onClick={() => setShowInvitePicker(true)}>
                                <ChatInfoIcon icon={UserPlus} color={BINDING_ACCENTS.voice} />
                                <div className="menu-label-group"><span className="menu-label">拉人进群</span></div>
                                <div className="menu-right"><ChevronRight size={16} /></div>
                            </button>
                        )}
                        {!session.isSpectator && (
                            <div className="menu-item">
                                <ChatInfoIcon icon={AlertCircle} color={BINDING_ACCENTS.memory} />
                                <div className="menu-label-group">
                                    <span className="menu-label">允许角色对我使用管理操作</span>
                                    <span className="menu-desc">开启后群主/管理员角色可以禁言你（不能踢你）</span>
                                </div>
                                <div className="menu-right">
                                    <Toggle
                                        checked={allowAdminOnUser}
                                        onChange={c => { setAllowAdminOnUser(c); updateSession({ allowAdminActionsOnUser: c }); }}
                                    />
                                </div>
                            </div>
                        )}
                        {!session.isSpectator && ownerKey !== GROUP_SELF_KEY && (
                            <button className="menu-item" onClick={reclaimOwnership}>
                                <ChatInfoIcon icon={Users} color="var(--c-danger)" />
                                <div className="menu-label-group">
                                    <span className="menu-label menu-label-danger">收回群主身份</span>
                                    <span className="menu-desc">上帝操作：无视群规则直接拿回群主</span>
                                </div>
                            </button>
                        )}
                    </ChatSettingsGroup>
                )}

                {/* 状态栏（状态区）：群聊只提供一个简洁总开关；私聊沿用原生/自定义完整设置。 */}
                <ChatSettingsGroup title="状态栏">
                    {session.isGroup ? (
                        <div className="menu-item">
                            <ChatInfoIcon icon={Sparkles} color={BINDING_ACCENTS.preset} />
                            <div className="menu-label-group">
                                <span className="menu-label">群聊状态栏</span>
                                <span className="menu-desc">关闭后不再生成好感度 / 占有欲 / 焦虑值与内心状态卡</span>
                            </div>
                            <div className="menu-right">
                                <Toggle
                                    checked={statusRegion.mode !== "off"}
                                    onChange={enabled => {
                                        if (!enabled) {
                                            saveStatusRegion({ ...statusRegion, mode: "off" });
                                            return;
                                        }
                                        const restoredMode = groupStatusLastMode === "custom" && statusRegion.contract.trim() && statusRegion.renderHtml.trim()
                                            ? "custom"
                                            : "native";
                                        saveStatusRegion({ ...statusRegion, mode: restoredMode });
                                    }}
                                />
                            </div>
                        </div>
                    ) : (
                        <>
                            <div className="menu-item">
                                <ChatInfoIcon icon={Code} color={BINDING_ACCENTS.preset} />
                                <div className="menu-label-group">
                                    <span className="menu-label">原生状态栏</span>
                                    <span className="menu-desc">{statusPresetSupported ? "状态值与内心的默认输出（关闭后整块从提示词移除）" : "当前预设未声明状态区宏，仅默认预设支持"}</span>
                                </div>
                                <div className="menu-right">
                                    {statusUsesGlobal && <span className="menu-desc mr-2">跟随全局</span>}
                                    <Toggle
                                        checked={statusRegion.mode === "native"}
                                        disabled={!statusPresetSupported}
                                        onChange={c => {
                                            if (!statusPresetSupported) return;
                                            saveStatusRegion({
                                                ...statusRegion,
                                                mode: c ? "native" : (statusRegion.contract.trim() && statusRegion.renderHtml.trim() ? "custom" : "off"),
                                            });
                                        }}
                                    />
                                </div>
                            </div>
                            {statusPresetSupported && statusRegion.mode !== "native" && (
                                <div className="menu-item cursor-pointer" onClick={openStatusRegionDialog}>
                                    <ChatInfoIcon icon={Sparkles} color={BINDING_ACCENTS.preset} />
                                    <div className="menu-label-group">
                                        <span className="menu-label">自定义状态栏</span>
                                        <span className="menu-desc">{isCustomStatusRegionActive(statusRegion)
                                            ? "已启用——点此编辑契约与渲染"
                                            : statusRegion.contract.trim() && statusRegion.renderHtml.trim()
                                                ? "已停用——配置保留，拨开关重新启用"
                                                : "未配置——点此填写契约与渲染"}</span>
                                    </div>
                                    <div className="menu-right" onClick={e => e.stopPropagation()}>
                                        <Toggle
                                            checked={isCustomStatusRegionActive(statusRegion)}
                                            onChange={c => {
                                                if (!c) { saveStatusRegion({ ...statusRegion, mode: "off" }); return; }
                                                if (statusRegion.contract.trim() && statusRegion.renderHtml.trim()) {
                                                    saveStatusRegion({ ...statusRegion, mode: "custom" });
                                                } else {
                                                    openStatusRegionDialog();
                                                }
                                            }}
                                        />
                                    </div>
                                </div>
                            )}
                            {statusPresetSupported && !statusUsesGlobal && (
                                <button className="menu-item" onClick={() => { clearStatusRegionConfig(session.id); setStatusRegion(getStatusRegionConfig(session.id, true)); setStatusUsesGlobal(true); }}>
                                    <ChatInfoIcon icon={Sparkles} color={BINDING_ACCENTS.preset} />
                                    <div className="menu-label-group"><span className="menu-label">状态栏恢复全局</span><span className="menu-desc">删除当前会话覆盖设置</span></div>
                                    <div className="menu-right"><ChevronRight size={16} /></div>
                                </button>
                            )}
                        </>
                    )}
                </ChatSettingsGroup>

                {!session.isGroup&&<InspectionPermissionSettings owner={session.contactId}/>}
                {/* Toggles */}
                <ChatSettingsCluster>

                    {/* 仿真拉黑：仅私聊提供 */}
                    <ChatSettingsGroup split title="消息接收">
                        {!session.isGroup && (
                            <div className="menu-item">
                                <ChatInfoIcon icon={Ban} color="#e5484d" />
                                <div className="menu-label-group">
                                    <span className="menu-label">拉黑 TA</span>
                                    <span className="menu-desc">拉黑后 TA 会知道被你拉黑并做出反应；TA 发的消息会被你拒收（TA 的消息旁显示红色感叹号），你的消息不受影响</span>
                                </div>
                                <div className="menu-right">
                                    <Toggle checked={isBlacklisted} onChange={handleToggleBlacklist} />
                                </div>
                            </div>
                        )}
                        {!session.isGroup && (
                            <div className="menu-item">
                                <ChatInfoIcon icon={Sparkles} color={BINDING_ACCENTS.api} />
                                <div className="menu-label-group">
                                    <span className="menu-label">忙时挂起</span>
                                    <span className="menu-desc">开启后参考日历与角色作息决定是否延迟回复；关闭时不限制召唤回复。</span>
                                </div>
                                <div className="menu-right">
                                    <Toggle checked={busyHoldEnabled} onChange={checked => {
                                        setBusyHoldEnabled(checked);
                                        updateSession({ busyHoldEnabled: checked });
                                    }} />
                                </div>
                            </div>
                        )}
                    </ChatSettingsGroup>
                    {!ios && visionRow}

                        <ChatSettingsGroup split title="双语翻译">
                            <div className="menu-item">
                                <ChatInfoIcon icon={MessageSquare} color={CONTENT_APP_ACCENTS.chat} />
                                <div className="menu-label-group">
                                    <span className="menu-label">双语翻译</span>
                                    <span className="menu-desc">{session.isGroup ? "外语发言自动附中文译文" : "外语回复自动附中文译文"}</span>
                                </div>
                                <div className="menu-right">
                                    <Toggle
                                        checked={bilingualTranslationEnabled}
                                        onChange={c => {
                                            setBilingualTranslationEnabled(c);
                                            updateSession({ bilingualTranslationEnabled: c });
                                        }}
                                    />
                                </div>
                            </div>
                            {bilingualTranslationEnabled && (
                                <>
                                    <div className="menu-item">
                                        <ChatInfoIcon icon={MessageSquare} color={BINDING_ACCENTS.voice} />
                                        <div className="menu-label-group">
                                            <span className="menu-label">折叠中文译文</span>
                                            <span className="menu-desc">关闭后默认直接展开中文</span>
                                        </div>
                                        <div className="menu-right">
                                            <Toggle
                                                checked={collapseBilingualTranslation}
                                                onChange={c => {
                                                    setCollapseBilingualTranslation(c);
                                                    updateSession({ collapseBilingualTranslation: c });
                                                }}
                                            />
                                        </div>
                                    </div>
                                    <button className="menu-item" onClick={openBilingualPromptEditor}>
                                        <ChatInfoIcon icon={MessageSquare} color={BINDING_ACCENTS.memory} />
                                        <div className="menu-label-group">
                                            <span className="menu-label">双语提示词</span>
                                        </div>
                                        <div className="menu-right">
                                            <span className="menu-desc mr-1">
                                                {bilingualTranslationPrompt === defaultBilingualPrompt && offlineBilingualTranslationPrompt === defaultOfflineBilingualPrompt ? "默认" : "已自定义"}
                                            </span>
                                            <ChevronRight size={16} />
                                        </div>
                                    </button>
                                </>
                            )}
                        </ChatSettingsGroup>
                        <ChatSettingsGroup split title="图片与消息生成">
                            {ios && visionRow}
                            <div className="menu-item">
                                <ChatInfoIcon icon={Smile} color={BINDING_ACCENTS.preset} />
                                <div className="menu-label-group">
                                    <span className="menu-label">丢弃无效表情包</span>
                                    <span className="menu-desc">角色发送不存在的表情包时自动丢弃该消息</span>
                                </div>
                                <div className="menu-right">
                                    <Toggle
                                        checked={discardInvalidStickers}
                                        onChange={c => {
                                            setDiscardInvalidStickers(c);
                                            updateSession({ discardInvalidStickers: c });
                                        }}
                                    />
                                </div>
                            </div>
                            <div className="menu-item">
                                <ChatInfoIcon icon={Sparkles} color={BINDING_ACCENTS.api} />
                                <div className="menu-label-group">
                                    <span className="menu-label">线上流式生成</span>
                                    <span className="menu-desc">仅当前会话：线上 AI 回复边生成边显示；关闭则整段返回</span>
                                </div>
                                <div className="menu-right">
                                    <Toggle
                                        checked={streamOnline}
                                        onChange={c => {
                                            setStreamOnline(c);
                                            updateSession({ streamOnline: c });
                                        }}
                                    />
                                </div>
                            </div>
                            <div className="menu-item">
                                <ChatInfoIcon icon={Sparkles} color={BINDING_ACCENTS.preset} />
                                <div className="menu-label-group">
                                    <span className="menu-label">线下流式生成</span>
                                    <span className="menu-desc">仅当前会话：线下 AI 回复边生成边显示；关闭则整段返回</span>
                                </div>
                                <div className="menu-right">
                                    <Toggle
                                        checked={streamOffline}
                                        onChange={c => {
                                            setStreamOffline(c);
                                            updateSession({ streamOffline: c });
                                        }}
                                    />
                                </div>
                            </div>
                        </ChatSettingsGroup>
                        <ChatSettingsGroup split title="线下互动">
                            {!session.isSpectator&&<>
                                <div className="menu-item"><ChatInfoIcon icon={Sparkles} color={BINDING_ACCENTS.preset}/><div className="menu-label-group"><span className="menu-label">线上走线下动作描写</span><span className="menu-desc">控制TA是否描写动作；你发送【动作正文】不受此开关限制</span></div><div className="menu-right"><Toggle checked={faceActions} onChange={value=>{setFaceActions(value);updateSession({faceToFaceActions:value});}}/></div></div>
                                {faceActions&&<div className="chat-face-settings"><label className="menu-label">动作字体颜色 <input type="color" value={faceColor||"#909090"} onChange={e=>{setFaceColor(e.target.value);updateSession({faceToFaceActionColor:e.target.value});}}/></label><label className="menu-label">动作字体大小 · {faceSize}%<input type="range" min="70" max="150" step="5" value={faceSize} onChange={e=>{const value=Number(e.target.value);setFaceSize(value);updateSession({faceToFaceActionSize:value});}}/></label><p className="chat-face-to-face-action" style={{color:faceColor||undefined,fontSize:faceSize+"%"}}>他放下手里的杯子，顺手拉开旁边的椅子。</p><button type="button" className="ui-btn ui-btn-outline" onClick={()=>{setFaceColor("");setFaceSize(100);updateSession({faceToFaceActionColor:"",faceToFaceActionSize:100});}}>恢复默认样式</button><label className="menu-label">动作描写提示词<textarea className="ui-input" rows={6} value={facePrompt} onChange={e=>{setFacePrompt(e.target.value);updateSession({faceToFaceActionPrompt:e.target.value});}}/></label><button type="button" className="ui-btn ui-btn-outline" onClick={()=>{setFacePrompt(DEFAULT_FACE_TO_FACE_ACTION_PROMPT);updateSession({faceToFaceActionPrompt:DEFAULT_FACE_TO_FACE_ACTION_PROMPT});}}>恢复默认提示词</button></div>}
                                {!session.isGroup&&<OfflineMusicIconSetting/>}
                            </>}
                            {session.isGroup ? (
                            <div className="menu-item">
                                <ChatInfoIcon icon={Sparkles} color={BINDING_ACCENTS.preset} />
                                <div className="menu-label-group">
                                    <span className="menu-label">线下摘要自动补提</span>
                                    <span className="menu-desc">仅当前会话：模型漏写 &lt;summary&gt; 时再发一次请求让它补；关闭则只调一次 API，漏了那轮就没摘要</span>
                                </div>
                                <div className="menu-right">
                                    <Toggle
                                        checked={offlineSummaryRetry}
                                        onChange={c => {
                                            setOfflineSummaryRetry(c);
                                            updateSession({ offlineSummaryRetry: c });
                                        }}
                                    />
                                </div>
                            </div>
                            ) : null}
                        </ChatSettingsGroup>

                </ChatSettingsCluster>

                {/* 与「设置 → 配置绑定 → 角色绑定 → 语音 API」共用同一字段。 */}
                {!session.isGroup && (
                    <ChatSettingsGroup title="语音方案">
                        <label className="menu-item">
                            <ChatInfoIcon icon={Mic} color={BINDING_ACCENTS.voice} />
                            <div className="menu-label-group">
                                <span className="menu-label">角色语音快捷绑定</span>
                                <span className="menu-desc">从已添加的语音方案中选择，同步到配置绑定</span>
                            </div>
                            <select data-picker="inline"
                                aria-label="角色语音快捷绑定"
                                className="chat-user-voice-select"
                                value={selectedCharacterVoiceId}
                                onChange={event => bindCharacterVoice(event.target.value)}
                            >
                                <option value="">继承全局（{inheritedVoiceName}）</option>
                                {availableVoiceConfigs.map(config => (
                                    <option key={config.id} value={config.id}>
                                        {config.name || config.provider || "未命名语音"}
                                    </option>
                                ))}
                            </select>
                        </label>
                        {availableVoiceConfigs.length === 0 && (
                            <div className="px-4 pb-3 ts-12 opacity-65">还没有语音方案，请先在设置中添加语音 API。</div>
                        )}
                    </ChatSettingsGroup>
                )}

                {/* 角色专属提示音：私聊单独设置，优先于全局聊天信息 */}
                {!session.isGroup && (
                    <SessionChatSoundsSection session={session} onUpdate={updateSession} />
                )}

                <ChatSettingsGroup title="通话">
                    <label className="menu-item">
                        <div className="menu-label-group">
                            <span className="menu-label">通话时谁先开口</span>
                            <span className="menu-desc">{session.isGroup ? "群语音 · 对方先说时从参会角色中选一位" : "适用于此会话的语音和视频通话"}</span>
                        </div>
                        <select data-picker="inline"
                            className="chat-user-voice-select"
                            value={firstSpeaker}
                            onChange={event => {
                                const next = event.target.value as CallFirstSpeaker;
                                saveCallFirstSpeaker(callPreferenceId, next);
                                setFirstSpeaker(next);
                            }}
                        >
                            <option value="user">我先说</option>
                            <option value="character">对方先说</option>
                            <option value="random">每通随机</option>
                        </select>
                    </label>
                </ChatSettingsGroup>

                {!ios && <div className="menu-group">{effectRow}</div>}

                {/* Backgrounds & UI */}
                <ChatSettingsGroup title="背景与特效">
                    {ios && effectRow}
                    <label className="menu-item">
                        <ChatInfoIcon icon={ImageIcon} color={BINDING_ACCENTS.api} />
                        <div className="menu-label-group"><span className="menu-label">聊天背景</span></div>
                        <div className="menu-right">
                            {backgroundImage ? <><span className="menu-desc mr-1">本会话</span><button className="menu-desc mr-1 text-[var(--c-danger)]" onClick={e => { e.preventDefault(); setBackgroundImage(""); updateSession({ backgroundImage: "" }); }}>恢复全局</button></> : <span className="menu-desc mr-1">跟随全局</span>}
                            <ChevronRight size={16} />
                        </div>
                        <input type="file" accept="image/*" onChange={e => handleImageUpload(e, setBackgroundImage, "backgroundImage")} className="hidden" />
                    </label>
                    {session.isGroup ? (
                        <>
                            <div className="menu-item" style={{ cursor: "default" }}>
                                <ChatInfoIcon icon={Video} color={BINDING_ACCENTS.voice} />
                                <div className="menu-label-group"><span className="menu-label">视频通话背景</span></div>
                            </div>
                            {groupChars.map(c => c && (
                                <label key={c.id} className="menu-item" style={{ paddingLeft: 72 }}>
                                    <div className="w-[24px] h-[24px] rounded-full overflow-hidden bg-[var(--c-input)] shrink-0">
                                        {c.avatar ? <img src={c.avatar} className="w-full h-full object-cover" alt="" /> : <ChatFallbackAvatar />}
                                    </div>
                                    <div className="menu-label-group"><span className="menu-label">{c.name}</span></div>
                                    <div className="menu-right">
                                        {groupVideoBgs[c.id] && <><span className="menu-desc mr-1">已设置</span><button className="menu-desc mr-1 text-[var(--c-danger)]" onClick={e => { e.preventDefault(); const updated = { ...groupVideoBgs }; delete updated[c.id]; setGroupVideoBgs(updated); updateSession({ groupVideoBackgrounds: updated }); }}>清除</button></>}
                                        <ChevronRight size={14} />
                                    </div>
                                    <input type="file" accept="image/*" onChange={e => handleGroupVideoBgUpload(e, c.id)} className="hidden" />
                                </label>
                            ))}
                            <label className="menu-item" style={{ paddingLeft: 72 }}>
                                <div className="w-[24px] h-[24px] rounded-full overflow-hidden bg-[var(--c-input)] shrink-0 flex items-center justify-center">
                                    {effectiveUserAvatar ? (
                                        <img src={effectiveUserAvatar} className="w-full h-full object-cover" alt="" />
                                    ) : (
                                        <span className="ts-11">{(userIdentity?.name || "我")[0]}</span>
                                    )}
                                </div>
                                <div className="menu-label-group"><span className="menu-label">{userIdentity?.name || "我"}</span></div>
                                <div className="menu-right">
                                    {groupVideoBgs["self"] && <><span className="menu-desc mr-1">已设置</span><button className="menu-desc mr-1 text-[var(--c-danger)]" onClick={e => { e.preventDefault(); const updated = { ...groupVideoBgs }; delete updated["self"]; setGroupVideoBgs(updated); updateSession({ groupVideoBackgrounds: updated }); }}>清除</button></>}
                                    <ChevronRight size={14} />
                                </div>
                                <input type="file" accept="image/*" onChange={e => handleGroupVideoBgUpload(e, "self")} className="hidden" />
                            </label>
                        </>
                    ) : (
                        <label className="menu-item">
                            <ChatInfoIcon icon={Video} color={BINDING_ACCENTS.voice} />
                            <div className="menu-label-group"><span className="menu-label">视频通话背景</span></div>
                            <div className="menu-right">
                                {videoBackground && <><span className="menu-desc mr-1">已设置</span><button className="menu-desc mr-1 text-[var(--c-danger)]" onClick={e => { e.preventDefault(); setVideoBackground(""); updateSession({ videoBackground: "" }); }}>清除</button></>}
                                <ChevronRight size={16} />
                            </div>
                            <input type="file" accept="image/*" onChange={e => handleImageUpload(e, setVideoBackground, "videoBackground")} className="hidden" />
                        </label>
                    )}
                    {!session.isGroup && <label className="menu-item">
                        <ChatInfoIcon icon={ImageIcon} color={BINDING_ACCENTS.voice} />
                        <div className="menu-label-group"><span className="menu-label">我的通话形象</span><span className="menu-desc">关闭摄像头时显示在右上角；未设置则使用我的 Chat 头像</span></div>
                        <div className="menu-right">
                            {callAppearance && <><span className="menu-desc mr-1">已设置</span><button type="button" className="menu-desc mr-1 text-[var(--c-danger)]" onClick={e => { e.preventDefault(); setCallAppearance(""); updateSession({ callAppearance: "" }); }}>清除</button></>}
                            <ChevronRight size={16} />
                        </div>
                        <input type="file" accept="image/*" onChange={e => handleImageUpload(e, setCallAppearance, "callAppearance")} className="hidden" />
                    </label>}
                    <label className="menu-item">
                        <ChatInfoIcon icon={Mic} color={BINDING_ACCENTS.voice} />
                        <div className="menu-label-group"><span className="menu-label">语音通话背景</span></div>
                        <div className="menu-right">
                            {voiceBackground && <><span className="menu-desc mr-1">已设置</span><button className="menu-desc mr-1 text-[var(--c-danger)]" onClick={e => { e.preventDefault(); setVoiceBackground(""); updateSession({ voiceBackground: "" }); }}>清除</button></>}
                            <ChevronRight size={16} />
                        </div>
                        <input type="file" accept="image/*" onChange={e => handleImageUpload(e, setVoiceBackground, "voiceBackground")} className="hidden" />
                    </label>
                </ChatSettingsGroup>

                {/* Advanced */}
                <ChatSettingsGroup title="输入与自定义样式">
                    <KeyboardAutoSendDebounceItem sessionId={session.id} />
                    <button className="menu-item" onClick={() => setEditingCSS(true)}>
                        <ChatInfoIcon icon={Code} color={BINDING_ACCENTS.embedding} />
                        <div className="menu-label-group"><span className="menu-label">自定义 CSS 样式</span><span className="menu-desc">{customCSS.trim() ? "仅使用本会话 CSS" : "跟随全局聊天室 CSS"}</span></div>
                        <div className="menu-right">
                            {customCSS.trim() && <span className="menu-desc mr-1">已设置</span>}
                            <ChevronRight size={16} />
                        </div>
                    </button>
                </ChatSettingsGroup>

                {/* Destructive Actions */}
                <ChatSettingsCluster>
                    <ChatSettingsGroup split title="联系人管理">
                        {!session.isGroup && (
                        <button className="menu-item" onClick={() => setShowConfirmDelete(true)}>
                            <ChatInfoIcon icon={UserMinus} color="var(--c-danger)" />
                            <div className="menu-label-group"><span className="menu-label menu-label-danger">删除好友</span></div>
                        </button>
                        )}
                    </ChatSettingsGroup>
                    <ChatSettingsGroup split title="清理记录">
                        <button className="menu-item" onClick={() => setShowConfirmClearTools(true)}>
                            <ChatInfoIcon icon={Code} color="var(--c-danger)" />
                            <div className="menu-label-group">
                                <span className="menu-label menu-label-danger">清理原生tool调用历史——防报错</span>
                                <span className="menu-desc">切换到文本协议 API 前使用</span>
                            </div>
                        </button>
                        <button className="menu-item" onClick={() => setShowConfirmClear(true)}>
                            <ChatInfoIcon icon={Trash2} color="var(--c-danger)" />
                            <div className="menu-label-group">
                                <span className="menu-label menu-label-danger">清空线上聊天记录</span>
                                <span className="menu-desc">不影响线下模式记录</span>
                            </div>
                        </button>
                        <button
                            className="menu-item"
                            disabled={offlineHistoryBusy}
                            onClick={() => {
                                if (!offlineHistoryBusy) setShowConfirmClearOffline(true);
                            }}
                            style={offlineHistoryBusy ? { opacity: 0.55, cursor: "not-allowed" } : undefined}
                        >
                            <ChatInfoIcon icon={Trash2} color="var(--c-danger)" />
                            <div className="menu-label-group">
                                <span className="menu-label menu-label-danger">清空线下聊天记录</span>
                                <span className="menu-desc">
                                    {offlineHistoryBusy ? "线下回复生成中，完成后再清空" : "清空当前及归档线下原文，保留已写入的长期记忆"}
                                </span>
                            </div>
                        </button>
                    </ChatSettingsGroup>
                    <ChatSettingsGroup split title="移除会话">
                        <button
                            className="menu-item"
                            disabled={offlineHistoryBusy}
                            onClick={() => {
                                if (!offlineHistoryBusy) setShowConfirmDeleteSession(true);
                            }}
                            style={offlineHistoryBusy ? { opacity: 0.55, cursor: "not-allowed" } : undefined}
                        >
                            <ChatInfoIcon icon={Trash2} color="var(--c-danger)" />
                            <div className="menu-label-group">
                                <span className="menu-label menu-label-danger">删除会话</span>
                                <span className="menu-desc">
                                    {offlineHistoryBusy
                                        ? "线下回复生成中，完成后再删除"
                                        : session.isGroup
                                            ? "解散并移除该群聊，线上线下记录一并删除"
                                            : "移除该会话及线上线下记录，好友保留"}
                                </span>
                            </div>
                        </button>
                    </ChatSettingsGroup>
                </ChatSettingsCluster>

            </ChatSettingsMenu>

            {/* Modal: Group member actions */}
            {memberActionKey && (
                <div className="modal-overlay" onClick={() => setMemberActionKey(null)}>
                    <div className="modal-dialog" onClick={e => e.stopPropagation()}>
                        <span className="modal-header-title">
                            {getGroupMemberDisplayName(memberActionKey, userName)}
                            {roleLabel(memberActionKey) ? `（${roleLabel(memberActionKey)}）` : ""}
                        </span>
                        <div className="flex flex-col gap-2 w-full">
                            {canSetGroupNickname(session, GROUP_SELF_KEY, memberActionKey) && <button className="ui-btn ui-btn-ghost w-full" onClick={() => openGroupNickname(memberActionKey)}>设置群昵称</button>}
                            {memberActionsFor(memberActionKey).map(item => (
                                <button
                                    key={item.action}
                                    className={`ui-btn flex-1 ${item.danger ? "ui-btn-danger" : "ui-btn-ghost"}`}
                                    onClick={() => {
                                        if (item.action === "mute") {
                                            setMutePickerKey(memberActionKey);
                                            setMemberActionKey(null);
                                        } else {
                                            performAdminAction(item.action, memberActionKey);
                                        }
                                    }}
                                >
                                    {item.label}
                                </button>
                            ))}
                        </div>
                        <button className="ui-btn ui-btn-ghost w-full" onClick={() => setMemberActionKey(null)}>取消</button>
                    </div>
                </div>
            )}

            {/* Modal: Mute duration picker */}
            {mutePickerKey && (
                <div className="modal-overlay" onClick={() => setMutePickerKey(null)}>
                    <div className="modal-dialog" onClick={e => e.stopPropagation()}>
                        <span className="modal-header-title">禁言 {getGroupMemberDisplayName(mutePickerKey, userName)}</span>
                        <div className="flex flex-col gap-2 w-full">
                            {MUTE_DURATION_OPTIONS.map(minutes => (
                                <button
                                    key={minutes}
                                    className="ui-btn ui-btn-ghost flex-1"
                                    onClick={() => performAdminAction("mute", mutePickerKey, minutes)}
                                >
                                    {formatMuteDurationLabel(minutes)}
                                </button>
                            ))}
                        </div>
                        <button className="ui-btn ui-btn-ghost w-full" onClick={() => setMutePickerKey(null)}>取消</button>
                    </div>
                </div>
            )}

            {/* Modal: Invite picker */}
            {showInvitePicker && (
                <div className="modal-overlay" onClick={() => setShowInvitePicker(false)}>
                    <div className="modal-dialog" onClick={e => e.stopPropagation()}>
                        <span className="modal-header-title">拉人进群</span>
                        {inviteCandidates.length === 0 ? (
                            <span className="menu-desc">没有可以拉进群的联系人</span>
                        ) : (
                            <div className="chat-contact-list">
                                {inviteCandidates.map(c => (
                                    <div
                                        key={c.id}
                                        className="chat-contact-item"
                                        onClick={() => performAdminAction("invite", c.id)}
                                    >
                                        <div className="chat-contact-avatar">
                                            {c.avatar ? <img src={c.avatar} alt="" /> : <ChatFallbackAvatar />}
                                        </div>
                                        <span className="chat-contact-name">{c.name}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                        <button className="ui-btn ui-btn-ghost w-full" onClick={() => setShowInvitePicker(false)}>取消</button>
                    </div>
                </div>
            )}

            {/* Modal: Alias / Group Name */}
            {editingAlias && (
                <div className="modal-overlay">
                    <div className="modal-dialog">
                        <div className="ts-17 font-semibold text-center text-[var(--c-text)]">{session.isGroup ? "修改群名" : "修改备注"}</div>
                        <Input
                            type="text"
                            value={session.isGroup ? groupName : alias}
                            onChange={e => session.isGroup ? setGroupName(e.target.value) : setAlias(e.target.value)}
                            placeholder={session.isGroup ? "输入群名" : (character?.name || "输入备注名")}
                        />
                        <div className="flex gap-3 w-full">
                            <button onClick={() => setEditingAlias(false)} className="ui-btn ui-btn-ghost flex-1">取消</button>
                            <button onClick={() => {
                                if (session.isGroup) {
                                    updateSession({ groupName });
                                } else {
                                    updateSession({ alias });
                                }
                                setEditingAlias(false);
                            }} className="ui-btn ui-btn-success flex-1">保存</button>
                        </div>
                    </div>
                </div>
            )}

            {editingGroupIntroduction && session.isGroup && (
                <div className="modal-overlay" onClick={() => setEditingGroupIntroduction(false)}>
                    <div className="modal-dialog" onClick={event => event.stopPropagation()}>
                        <div className="ts-17 font-semibold text-center text-[var(--c-text)]">群介绍</div>
                        <span className="menu-desc">不会显示给群成员，也不会作为任何人的发言写进聊天记录。适合写这个群的长期氛围、话题范围和聊天习惯。</span>
                        <textarea
                            className="ui-input chat-bilingual-prompt-textarea chat-bilingual-prompt-textarea--split"
                            value={groupIntroductionDraft}
                            maxLength={2000}
                            onChange={event => setGroupIntroductionDraft(event.target.value)}
                            placeholder="例如：这是六个人平时闲聊的小群，讲话比较碎，可以互相插话和吐槽；不要每个人每轮都说话，也不要总围着用户展开。"
                        />
                        <div className="flex gap-3 w-full">
                            <button className="ui-btn ui-btn-ghost flex-1" onClick={() => setEditingGroupIntroduction(false)}>取消</button>
                            <button className="ui-btn ui-btn-success flex-1" onClick={() => {
                                updateSession({ groupIntroduction: groupIntroductionDraft.trim() });
                                setEditingGroupIntroduction(false);
                            }}>保存</button>
                        </div>
                    </div>
                </div>
            )}

            {editingGroupNicknameKey && (
                <div className="modal-overlay" onClick={() => setEditingGroupNicknameKey(null)}>
                    <div className="modal-dialog" onClick={event => event.stopPropagation()}>
                        <div className="ts-17 font-semibold text-center text-[var(--c-text)]">设置群昵称</div>
                        <span className="menu-desc">{editingGroupNicknameKey === GROUP_SELF_KEY ? "我的群昵称" : groupMemberName(session, editingGroupNicknameKey, characters.find(c => c.id === editingGroupNicknameKey), userName)} · 留空恢复 Chat 网名</span>
                        <Input value={groupNicknameDraft} maxLength={24} onChange={event => setGroupNicknameDraft(event.target.value)} placeholder="输入群昵称" />
                        <div className="flex gap-3 w-full">
                            <button className="ui-btn ui-btn-ghost flex-1" onClick={() => setEditingGroupNicknameKey(null)}>取消</button>
                            <button className="ui-btn ui-btn-success flex-1" onClick={saveGroupNickname}>保存</button>
                        </div>
                    </div>
                </div>
            )}

            {showTakeoutLocations && !session.isGroup && (
                <div className="modal-overlay" onClick={() => setShowTakeoutLocations(false)}>
                    <div className="modal-dialog" onClick={event => event.stopPropagation()}>
                        <div className="ts-17 font-semibold text-center text-[var(--c-text)]">TA 给我点外卖</div>
                        <span className="menu-desc">外卖送到我的位置；双方异地时，店铺和价格按我的所在地生成。</span>
                        <label className="w-full ts-13">我的位置<Input value={userTakeoutLocation} onChange={event => setUserTakeoutLocation(event.target.value)} placeholder="例如：中国上海" /></label>
                        <label className="w-full ts-13">TA 的位置<Input value={characterTakeoutLocation} onChange={event => setCharacterTakeoutLocation(event.target.value)} placeholder="例如：韩国首尔" /></label>
                        <div className="menu-item w-full">
                            <div className="menu-label-group"><span className="menu-label">允许 TA 给我点外卖</span></div>
                            <div className="menu-right"><Toggle checked={allowCharacterTakeout} onChange={setAllowCharacterTakeout} /></div>
                        </div>
                        <div className="flex gap-3 w-full">
                            <button className="ui-btn ui-btn-ghost flex-1" onClick={() => setShowTakeoutLocations(false)}>取消</button>
                            <button className="ui-btn ui-btn-success flex-1" onClick={() => {
                                if (allowCharacterTakeout && (!userTakeoutLocation.trim() || !characterTakeoutLocation.trim())) {
                                    alert("开启前请填写双方位置"); return;
                                }
                                updateSession({ allowCharacterTakeout, userTakeoutLocation: userTakeoutLocation.trim().slice(0, 120), characterTakeoutLocation: characterTakeoutLocation.trim().slice(0, 120) });
                                setShowTakeoutLocations(false);
                            }}>保存</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal: Bilingual Prompt */}
            {editingBilingualPrompt && (
                <div className="modal-overlay">
                    <div className="modal-dialog chat-bilingual-prompt-dialog">
                        <div className="ts-17 font-semibold text-center text-[var(--c-text)]">双语提示词</div>
                        <div className="chat-bilingual-prompt-stack">
                            <div className="chat-bilingual-prompt-section">
                                <div className="chat-bilingual-prompt-head">
                                    <div>
                                        <div className="chat-bilingual-prompt-title">线上聊天提示词</div>
                                        <div className="chat-bilingual-prompt-desc">即时通讯、富媒体和聊天气泡输出使用。</div>
                                    </div>
                                    <button
                                        type="button"
                                        className="chat-bilingual-prompt-reset"
                                        onClick={() => setBilingualPromptDraft(defaultBilingualPrompt)}
                                    >
                                        默认
                                    </button>
                                </div>
                                <textarea
                                    className="ui-input chat-bilingual-prompt-textarea chat-bilingual-prompt-textarea--split"
                                    value={bilingualPromptDraft}
                                    onChange={e => setBilingualPromptDraft(e.target.value)}
                                />
                            </div>
                            <div className="chat-bilingual-prompt-section">
                                <div className="chat-bilingual-prompt-head">
                                    <div>
                                        <div className="chat-bilingual-prompt-title">线下模式提示词</div>
                                        <div className="chat-bilingual-prompt-desc">只约束线下连续叙事中的角色对白。</div>
                                    </div>
                                    <button
                                        type="button"
                                        className="chat-bilingual-prompt-reset"
                                        onClick={() => setOfflineBilingualPromptDraft(defaultOfflineBilingualPrompt)}
                                    >
                                        默认
                                    </button>
                                </div>
                                <textarea
                                    className="ui-input chat-bilingual-prompt-textarea chat-bilingual-prompt-textarea--split"
                                    value={offlineBilingualPromptDraft}
                                    onChange={e => setOfflineBilingualPromptDraft(e.target.value)}
                                />
                            </div>
                        </div>
                        <div className="flex gap-3 w-full">
                            <button
                                onClick={() => {
                                    setBilingualPromptDraft(defaultBilingualPrompt);
                                    setOfflineBilingualPromptDraft(defaultOfflineBilingualPrompt);
                                }}
                                className="ui-btn ui-btn-outline flex-1"
                            >
                                全部默认
                            </button>
                            <button onClick={() => setEditingBilingualPrompt(false)} className="ui-btn ui-btn-ghost flex-1">
                                取消
                            </button>
                            <button onClick={saveBilingualPromptDraft} className="ui-btn ui-btn-success flex-1">
                                保存
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal: Screen Effects */}
            {showScreenEffects && <ScreenEffectSettingsModal onClose={() => setShowScreenEffects(false)} />}

            {/* Modal: Confirm Clear History */}
            {showConfirmClear && (
                <ConfirmDialog
                    title="确定要清空线上聊天记录吗？"
                    message="只清空普通聊天记录，不影响线下模式记录。清空后无法恢复。是否继续？"
                    icon={AlertCircle}
                    variant="danger"
                    confirmLabel="清空"
                    cancelLabel="取消"
                    onConfirm={handleClearHistory}
                    onCancel={() => setShowConfirmClear(false)}
                />
            )}

            {/* Modal: Confirm Clear Offline History */}
            {showConfirmClearOffline && (
                <ConfirmDialog
                    title="确定要清空线下聊天记录吗？"
                    message="会清空当前及归档线下原文，保留已写入的长期记忆，不影响线上聊天与已保存的长期记忆。清空后无法恢复。是否继续？"
                    icon={AlertCircle}
                    variant="danger"
                    confirmLabel="清空"
                    cancelLabel="取消"
                    onConfirm={handleClearOfflineHistory}
                    onCancel={() => setShowConfirmClearOffline(false)}
                />
            )}

            {/* Modal: Confirm Clear Tool History */}
            {showConfirmClearTools && (
                <ConfirmDialog
                    title="清理工具调用历史？"
                    message="将移除本会话中的工具调用记录、工具结果记录，并清除助手消息里的原生工具调用元数据。普通聊天内容不会删除。"
                    icon={AlertCircle}
                    variant="danger"
                    confirmLabel="清理"
                    cancelLabel="取消"
                    onConfirm={handleClearToolHistory}
                    onCancel={() => setShowConfirmClearTools(false)}
                />
            )}

            {/* Modal: Confirm Delete Session */}
            {showConfirmDeleteSession && (
                <ConfirmDialog
                    title="确定要删除该会话吗？"
                    message={session.isGroup
                        ? "群聊将从列表移除，线上与线下聊天记录一并删除，无法恢复。是否继续？"
                        : "会话将从列表移除，线上与线下聊天记录一并删除，好友不受影响，重新发起聊天会从空白开始。是否继续？"}
                    icon={AlertCircle}
                    variant="danger"
                    confirmLabel="删除"
                    cancelLabel="取消"
                    onConfirm={handleDeleteSession}
                    onCancel={() => setShowConfirmDeleteSession(false)}
                />
            )}

            {/* Modal: Confirm Delete Friend */}
            {showConfirmDelete && (
                <ConfirmDialog
                    title="确定要删除该好友吗？"
                    message="删除后对方将从联系人列表消失，聊天和朋友圈将被隐藏。重新添加好友后可恢复。"
                    icon={AlertCircle}
                    variant="danger"
                    confirmLabel="删除"
                    cancelLabel="取消"
                    onConfirm={() => {
                        removeChatContact(session.contactId);
                        // Fire-and-forget: AI reacts to being deleted
                        triggerDeleteFriendReaction(session.contactId).catch(() => {});
                        setShowConfirmDelete(false);
                        onDeleteFriend?.();
                    }}
                    onCancel={() => setShowConfirmDelete(false)}
                />
            )}

            {/* Sub-page: Custom CSS */}
            {editingCSS && (
                <div style={{ position: "absolute", inset: 0, zIndex: 9999, background: "#ffffff" }}>
                <div style={{ position: "absolute", inset: 0, background: "var(--c-page-body-bg)" }}>
                    <ChatSettingsShell title="自定义 CSS" onBack={() => setEditingCSS(false)}>
                        <div className="theme-section-page">
                            <p className="ts-13 text-[var(--c-text)] mb-3 leading-relaxed">
                                支持 :root 变量和选择器，仅作用于本会话。填写后只使用本会话 CSS；清空后跟随全局聊天室 CSS。
                            </p>
                            <textarea
                                className="ui-textarea font-mono ts-13 leading-relaxed flex-1"
                                style={{ minHeight: 280, resize: "none" }}
                                placeholder={`:root {\n  --c-bubble-self: #95ec69;\n}\n\n.chat-bubble-role-user {\n  border-radius: 6px;\n}\n\n.chat-html-inline-frame {\n  max-height: min(36vh, 340px);\n}`}
                                value={customCSS}
                                onChange={e => setCustomCSS(e.target.value)}
                                spellCheck={false}
                            />
                            <div className="flex gap-2 mt-3 items-center">
                                <CSSSchemeBar includeChatBuiltins target="chat_session" currentCSS={customCSS} onLoad={setCustomCSS} />
                                <button type="button" className="ui-btn ui-btn-outline flex-1" onClick={() => setCustomCSS(CHAT_SESSION_CSS_EXAMPLE)}>示例</button>
                                <button type="button" className="ui-btn ui-btn-outline flex-1" onClick={() => setCustomCSS("")}>清除</button>
                                <button type="button" className="ui-btn ui-btn-soft-action flex-1" onClick={() => { updateSession({ customCSS }); window.dispatchEvent(new CustomEvent("chat-session-css-updated", { detail: { sessionId: session.id, css: customCSS } })); setEditingCSS(false); }}>应用</button>
                            </div>
                        </div>
                    </ChatSettingsShell>
                </div>
                </div>
            )}

            {showCallArchives && <ChatCallArchivesPage sessionId={session.id} directCharacterName={session.isGroup ? undefined : character?.name?.trim()} onClose={() => setShowCallArchives(false)} />}
            {/* Sub-page: TA 的电脑 */}
            {showComputer && (
                <CharacterComputerPage
                    characterId={session.contactId}
                    characterName={characterName}
                    onClose={() => setShowComputer(false)}
                />
            )}

            {/* Sub-page: Search History */}
            {showOfflineSearch && onOfflineJump && (
                <OfflineRecordSearch sessionId={session.id} user={userName} character={characterName}
                    onBack={() => setShowOfflineSearch(false)} onJump={onOfflineJump} />
            )}
            {showSearch && (
                <div style={{ position: "absolute", inset: 0, zIndex: 9999, background: "#ffffff" }}>
                <div style={{ position: "absolute", inset: 0, background: "var(--c-page-body-bg)" }}>
                    <PageShell title="查找聊天记录" onBack={closeSearchPanel} bodyRef={searchBodyRef}>
                        <div className="px-4 pt-2 pb-3 flex items-center gap-2">
                            <input
                                autoFocus
                                type="text"
                                placeholder="搜索聊天记录..."
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                                onKeyDown={e => {
                                    if (e.key === "Enter") {
                                        e.preventDefault();
                                        runSearch();
                                    }
                                }}
                                className="ui-input flex-1 min-w-0"
                            />
                            <button
                                type="button"
                                aria-label="搜索聊天记录"
                                title="搜索"
                                onClick={runSearch}
                                disabled={isSearching}
                                className="h-10 w-10 shrink-0 grid place-items-center border-0 bg-transparent text-[var(--c-icon)] disabled:opacity-40"
                            >
                                <Search size={20} strokeWidth={2.1} />
                            </button>
                        </div>
                        <div className="flex flex-col gap-4 px-4 pb-4">
                            {!searchMode && searchHistoryMessages.length === 0 && (
                                <div className="ui-empty">
                                    <span className="menu-desc">暂无聊天记录</span>
                                </div>
                            )}
                            {searchMode && isSearching && searchResults.length === 0 && (
                                <div className="ui-empty">
                                    <span className="menu-desc">正在搜索...</span>
                                </div>
                            )}
                            {searchMode && !isSearching && searchResults.length === 0 && (
                                <div className="ui-empty">
                                    <span className="menu-desc">无相关聊天记录</span>
                                </div>
                            )}
                            {displayedSearchMessages.map(renderSearchMessage)}
                            {!searchMode && searchHasMore && (
                                <button
                                    type="button"
                                    className="cp-thread-load-older chat-record-load-more"
                                    onClick={loadMoreSearchHistory}
                                >
                                    查看更多消息
                                </button>
                            )}
                            {searchMode && searchResults.length > 0 && searchHasOlderResults && (
                                <button type="button" className="cp-thread-load-older chat-record-load-more" disabled={isSearching} onClick={loadMoreSearchResults}>
                                    {isSearching ? "正在查找…" : "查看更多消息"}
                                </button>
                            )}
                        </div>
                    </PageShell>
                </div>
                </div>
            )}
            {showAvatarDialog && !session.isGroup && (
                <div className="fixed inset-0 z-[10035] flex items-end justify-center bg-black/45 sm:items-center" role="dialog" aria-modal="true" aria-label="聊天资料" onClick={() => setShowAvatarDialog(false)}>
                    <div className="w-full max-w-md overflow-hidden rounded-t-[24px] bg-[var(--c-page-body-bg)] px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-4 text-[var(--c-text)] shadow-2xl sm:rounded-[24px]" onClick={event => event.stopPropagation()}>
                        <div className="mb-4 flex items-center justify-between px-1">
                            <div>
                                <div className="ts-17 font-semibold text-[var(--c-text-title)]">聊天资料</div>
                                <div className="mt-1 ts-12 opacity-55">Chat Profile 只影响聊天，不修改角色本体资料</div>
                            </div>
                            <button type="button" className="modal-header-btn modal-header-btn-muted" aria-label="关闭" onClick={() => setShowAvatarDialog(false)}><X size={18} /></button>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <button type="button" className="rounded-2xl bg-[var(--c-card-bg)] p-4 text-left shadow-sm" onClick={() => ownAvatarInputRef.current?.click()}>
                                <div className="mx-auto h-16 w-16 overflow-hidden rounded-full bg-[var(--c-input)]">
                                    {effectiveUserAvatar ? <img src={effectiveUserAvatar} className="h-full w-full object-cover" alt="我的头像" /> : <ChatFallbackAvatar />}
                                </div>
                                <div className="mt-3 text-center ts-14 font-medium text-[var(--c-text-title)]">我的头像</div>
                                <div className="mt-1 text-center ts-11 opacity-50">从相册更换</div>
                            </button>
                            <button type="button" className="rounded-2xl bg-[var(--c-card-bg)] p-4 text-left shadow-sm" onClick={() => characterAvatarInputRef.current?.click()}>
                                <div className="mx-auto h-16 w-16 overflow-hidden rounded-full bg-[var(--c-input)]">
                                    {chatAvatar ? <img src={chatAvatar} className="h-full w-full object-cover" alt="TA 的聊天头像" /> : <ChatFallbackAvatar />}
                                </div>
                                <div className="mt-3 text-center ts-14 font-medium text-[var(--c-text-title)]">{chatDisplayName || character?.name || "对方"}的聊天头像</div>
                                <div className="mt-1 text-center ts-11 opacity-50">只影响 Chat</div>
                            </button>
                        </div>

                        <div className="mt-3 rounded-2xl bg-[var(--c-card-bg)] px-4 py-3">
                            <div className="mb-2 ts-13 font-medium text-[var(--c-text-title)]">TA 的聊天昵称</div>
                            <div className="flex gap-2">
                                <Input
                                    type="text"
                                    value={chatProfileName}
                                    onChange={event => setChatProfileName(event.target.value)}
                                    placeholder={character?.name || "默认继承角色名"}
                                />
                                <button
                                    type="button"
                                    className="ui-btn ui-btn-success shrink-0 px-4"
                                    onClick={() => {
                                        updateChatCharacterProfile(session.contactId, { displayName: chatProfileName });
                                        setChatProfileName(getChatCharacterProfile(session.contactId)?.displayName || "");
                                        setAvatarRevision(value => value + 1);
                                    }}
                                >
                                    保存
                                </button>
                            </div>
                            <div className="mt-2 ts-11 leading-5 opacity-55">你的备注仍然优先显示；没有备注时才显示 TA 自己的聊天昵称。</div>
                        </div>

                        {chatProfile && (
                            <button
                                type="button"
                                className="mt-3 w-full rounded-xl py-2 ts-12 text-[var(--c-danger)]"
                                onClick={() => {
                                    resetChatCharacterProfile(session.contactId);
                                    setChatProfileName("");
                                    setAvatarRevision(value => value + 1);
                                }}
                            >
                                TA 的聊天资料恢复角色默认
                            </button>
                        )}

                        {session.userAvatarOverride && (
                            <button type="button" className="mt-3 w-full rounded-xl py-2 ts-12 text-[var(--c-danger)]" onClick={() => { updateSession({ userAvatarOverride: "" }); setAvatarRevision(value => value + 1); }}>我的头像恢复全局设置</button>
                        )}
                        <div className="mt-3 flex items-center gap-3 rounded-2xl bg-[var(--c-card-bg)] px-4 py-3">
                            <div className="min-w-0 flex-1">
                                <div className="ts-13 font-medium text-[var(--c-text-title)]">我更换头像后希望对方做出反应</div>
                                <div className="mt-1 ts-11 opacity-55">默认开启，关闭后不会通知对方</div>
                            </div>
                            <Toggle checked={notifyAvatarChange} onChange={checked => { setNotifyAvatarChange(checked); updateSession({ notifyCharacterOnUserAvatarChange: checked }); }} />
                        </div>
                        <p className="mt-3 px-1 ts-11 leading-5 opacity-55">你也可以在聊天中发送图片并暗示对方换头像；如果角色接受，只会更新 TA 的 Chat Profile，不会修改角色卡头像。</p>
                        <input ref={ownAvatarInputRef} type="file" accept="image/*" className="hidden" onChange={event => void handleAvatarInput(event, "own")} />
                        <input ref={characterAvatarInputRef} type="file" accept="image/*" className="hidden" onChange={event => void handleAvatarInput(event, "character")} />
                    </div>
                </div>
            )}
            {showStatusRegionDialog && (
                <div className="fixed inset-0 z-[10030] flex items-end justify-center bg-black/45 sm:items-center" role="dialog" aria-modal="true" aria-label="自定义状态栏">
                    <div className="flex max-h-[86vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-[var(--c-page-body-bg)] text-[var(--c-text)] shadow-2xl sm:rounded-2xl">
                        <div className="flex items-center justify-between px-5 pb-2 pt-4">
                            <div className="font-bold text-[var(--c-text-title)]">自定义状态栏</div>
                            <div className="flex items-center gap-1.5">
                                <button type="button" className="modal-header-btn modal-header-btn-muted" aria-label="状态栏方案" onClick={() => { setStatusSchemes(getSchemes(STATUS_SCHEME_TARGET)); setStatusSchemeDeleteId(null); setShowStatusSchemes(v => !v); }}><FolderOpen size={16} /></button>
                                <button type="button" className="modal-header-btn modal-header-btn-muted" aria-label="导入状态栏" onClick={() => statusImportInputRef.current?.click()}><Upload size={16} /></button>
                                <button type="button" className="modal-header-btn modal-header-btn-muted" aria-label="导出状态栏" onClick={exportStatusRegion}><Download size={16} /></button>
                                <button type="button" className="modal-header-btn modal-header-btn-muted" aria-label="关闭" onClick={() => setShowStatusRegionDialog(false)}><X size={18} /></button>
                            </div>
                            <input ref={statusImportInputRef} type="file" accept="application/json,.json" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) importStatusRegion(f); e.target.value = ""; }} />
                        </div>
                        <div className="flex-1 overflow-y-auto px-4 pb-4">
                            {showStatusSchemes && (
                                <div className="mb-3 rounded-xl p-3" style={{ background: "color-mix(in srgb, var(--c-text) 6%, transparent)" }}>
                                    <div className="ts-12 font-semibold text-[var(--c-text-title)]">方案</div>
                                    {statusSchemes.length === 0 && <div className="mt-1 ts-11 opacity-45">还没有保存的方案</div>}
                                    {statusSchemes.map(scheme => (
                                        <div key={scheme.id} className="mt-1.5 flex items-center gap-2">
                                            <button type="button" className="flex-1 truncate text-left ts-12" onClick={() => { applyStatusScheme(scheme); setShowStatusSchemes(false); }}>{scheme.name}</button>
                                            {statusSchemeDeleteId === scheme.id ? (
                                                <button type="button" className="ts-11 text-[var(--c-danger)]" onClick={() => { deleteScheme(scheme.id); setStatusSchemes(getSchemes(STATUS_SCHEME_TARGET)); setStatusSchemeDeleteId(null); }}>确认删除</button>
                                            ) : (
                                                <button type="button" className="modal-header-btn modal-header-btn-muted" aria-label={`删除方案 ${scheme.name}`} onClick={() => setStatusSchemeDeleteId(scheme.id)}><Trash2 size={13} /></button>
                                            )}
                                        </div>
                                    ))}
                                    <div className="mt-2 flex items-center gap-2">
                                        <input
                                            value={statusSchemeName}
                                            onChange={e => setStatusSchemeName(e.target.value)}
                                            placeholder="方案名称"
                                            className="ui-input flex-1"
                                            style={{ padding: "6px 10px", fontSize: 12, border: "none", borderRadius: 10, background: "var(--c-input)" }}
                                        />
                                        <button type="button" className="modal-header-btn modal-header-btn-muted" aria-label="保存当前为方案" onClick={() => {
                                            const name = statusSchemeName.trim();
                                            if (!name || !draftContract.trim() || !draftRender.trim()) return;
                                            saveScheme(STATUS_SCHEME_TARGET, name, JSON.stringify({ contract: draftContract, renderHtml: draftRender, previewRaw: statusPreviewRaw }));
                                            setStatusSchemes(getSchemes(STATUS_SCHEME_TARGET));
                                            setStatusSchemeName("");
                                        }}><Save size={15} /></button>
                                    </div>
                                </div>
                            )}
                            <div className="flex items-baseline justify-between px-1">
                                <span className="ts-12 font-semibold text-[var(--c-text-title)]">输出契约</span>
                                <span className="ts-10 opacity-40">整节写进提示词</span>
                            </div>
                            <textarea
                                value={draftContract}
                                onChange={e => setDraftContract(e.target.value)}
                                className="ui-input mt-1 w-full font-mono"
                                style={{ minHeight: 110, fontSize: 12, lineHeight: 1.6, border: "none", borderRadius: 12, background: "color-mix(in srgb, var(--c-text) 6%, transparent)" }}
                                spellCheck={false}
                            />
                            <div className="mt-3 flex items-baseline justify-between px-1">
                                <span className="ts-12 font-semibold text-[var(--c-text-title)]">输出渲染</span>
                                <span className="ts-10 opacity-40">HTML · 沙盒运行</span>
                            </div>
                            <textarea
                                value={draftRender}
                                onChange={e => setDraftRender(e.target.value)}
                                className="ui-input mt-1 w-full font-mono"
                                style={{ minHeight: 180, fontSize: 12, lineHeight: 1.6, border: "none", borderRadius: 12, background: "color-mix(in srgb, var(--c-text) 6%, transparent)" }}
                                spellCheck={false}
                            />
                            <div className="mt-3 flex items-center justify-between px-1">
                                <div className="flex items-baseline gap-2">
                                    <span className="ts-12 font-semibold text-[var(--c-text-title)]">预览</span>
                                    <span className="ts-10 opacity-40">示例数据可改</span>
                                </div>
                                <button type="button" className="modal-header-btn modal-header-btn-muted" aria-label="运行预览" onClick={() => setPreviewHtml(draftRender)}><Play size={15} /></button>
                            </div>
                            <textarea
                                value={statusPreviewRaw}
                                onChange={e => setStatusPreviewRaw(e.target.value)}
                                className="ui-input mt-1 w-full font-mono"
                                style={{ minHeight: 56, fontSize: 11, lineHeight: 1.5, border: "none", borderRadius: 12, background: "color-mix(in srgb, var(--c-text) 6%, transparent)" }}
                                spellCheck={false}
                            />
                            {previewHtml.trim() && (
                                <div className="mt-2 rounded-xl p-2" style={{ background: "color-mix(in srgb, var(--c-text) 6%, transparent)" }}>
                                    <CustomStatusFrame key={previewHtml + statusPreviewRaw} html={previewHtml} raw={statusPreviewRaw} />
                                </div>
                            )}
                        </div>
                        <div className="flex gap-2 px-5 pb-4 pt-1">
                            <button
                                type="button"
                                className="ui-btn flex-1"
                                onClick={() => setShowStatusRegionDialog(false)}
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                className="ui-btn ui-btn-primary flex-1"
                                onClick={() => {
                                    const contract = draftContract.trim();
                                    const renderHtml = draftRender.trim();
                                    saveStatusRegion({ mode: contract && renderHtml ? "custom" : "off", contract, renderHtml, previewRaw: statusPreviewRaw });
                                    setShowStatusRegionDialog(false);
                                }}
                            >
                                保存并启用
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </ChatSettingsShell>
    );
}
