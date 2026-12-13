import type { DebugInfo } from "./api-log-store";
import { ICONS, type IconId } from "./desktop-config";

// Prefer the desktop display name. Overrides cover aliases, casing and non-desktop tools.
const names: Record<string,string> = {
    custom_app:"自定义应用", x:"X", rednote:"小红书",
    adventure:"冒险", youtube:"YouTube", ytb:"YouTube", icity:"iCity",
    messages:"信息", content_translation:"内容翻译", wallet:"钱包", wallet_base:"钱包", wallet_living:"钱包",
    shopping_search:"购物", "chat-offline-image":"线下图片", cocreate:"共创", notes:"备忘录",
    email:"邮件", "chat-remark":"聊天备注", add_friend:"添加好友", bilibili:"B站",
    douban:"豆瓣", douyin:"抖音", instagram:"Instagram", mascot:"桌面宠物",
    reddit:"Reddit", steam:"Steam", takeout:"外卖", telegram:"Telegram",
    vn:"漫卷", weibo:"微博", interview:"在场", map:"地图",
    supporting_character:"生成配角", contact_card:"名片建档",
};
const groups = ["线上聊天", "线下聊天", "朋友圈", "应用", "插件", "记忆", "后台任务", "未区分"] as const;
type Group = typeof groups[number];

function source(group: Group, label: string, detail = label) {
    const title = group + " · " + detail;
    return {group, label, title, key: JSON.stringify([group, label]), order: groups.indexOf(group)};
}

function appName(id: string) {
    const app = id.startsWith("checkphone_") ? "checkphone" : id.toLowerCase();
    if (Object.hasOwn(names, app)) return names[app];
    return Object.hasOwn(ICONS, app) ? ICONS[app as IconId].label : undefined;
}

// Keep the inactive catalogue separate from selectable sources and their counts.
export const logAppLabels = [...new Set([
    "adventure", "browser", "calendar", "checkphone", "cocreate", "custom_app", "diary",
    "dwelling", "game", "interview_magazine", "lysn", "mascot", "music", "netflix", "notes", "novel",
    "phone", "photos", "question_box", "reading", "shopping", "sms", "story", "theqoo",
    "twitter", "vn", "wallet_base", "weverse", "worldline", "xiaohongshu", "ytb",
].map(appName).filter((name): name is string => !!name))].sort((a,b) => a.localeCompare(b,"zh-CN"));

const legacyApps: [RegExp,string][] = [
    [/^(?:iCity(?:浏览)?|手记互动|日记)(?:[:：·]|$)/i,"diary"], [/^NovelNow(?:[:：·]|$)/i,"novel"],
    [/^Netflix(?:[:：·]|$)/i,"netflix"], [/^直播回放摘要$/,"weverse"],
    [/^Weverse(?: Live| Notice| Official| Schedule)?(?:[:：·]|$)/i,"weverse"],
    [/^Lysn(?:[:：·]|$)/i,"lysn"], [/^(?:Theqoo|韩网论坛)(?:选题|[ :：·]|$)/i,"theqoo"],
    [/^(?:Twitter|推特|X)(?:[:：·]|$)/i,"twitter"], [/^(?:Youtube|Ytb|油管)(?:[:：·]|$)/i,"ytb"],
    [/^小红书(?:NPC|合并回复|[:：·]|$)/,"xiaohongshu"], [/^日历(?:批量)?[:：·]/,"calendar"],
    [/^查手机[:：·]/,"checkphone"], [/^栖所[:：·]/,"dwelling"], [/^阅读(?:对话)?[:：·]/,"reading"],
    [/^在场(?:主持人|主编|[:：·])/,"interview_magazine"], [/^冒险[:：·]/,"adventure"],
    [/^共创[:：·]/,"cocreate"], [/^购物(?:App|搜索)/i,"shopping"], [/^世界线(?:广播草稿|推进)/,"worldline"],
    [/^提问箱[:：·]/,"question_box"], [/^剧情[:：·]/,"story"],
];
const momentLabels: Record<string,string> = {
    post:"发帖", comment:"评论", reply:"回复", npc:"配角互动", npc_reply:"配角回复",
};
function momentSource(name: string, action?: string) {
    if (name === "合并回复") return source("朋友圈", name);
    const kind = action && Object.hasOwn(momentLabels,action) ? momentLabels[action] : "动态互动";
    return source("朋友圈", name && name !== "朋友圈" ? kind + " · " + name : kind);
}

const forumTranslation = /(?:^|\n)你只负责用户本人在匿名论坛发布文字的翻译/;

// Older entries may retain only part of the request or response. Prefer the
// outer batch boundary to any embedded app template (especially wallet entries).
function legacyGenerator(log: DebugInfo) {
    let wallet = false;
    const raw = typeof log.rawResponse === "string" ? log.rawResponse.trimStart() : "";
    if (/^(?:```\w*\s*)?<<<APP:[a-z_]+>>>/.test(raw)) return source("应用", "查手机");
    for (const m of log.messages ?? []) {
        const marker = m.marker?.replace(/^▸\s*/, "") || "";
        const text = typeof m.content === "string" ? m.content : "";
        if (/^(?:栖所·|dwelling_(?:layout|item))/.test(marker)) return source("应用", "栖所");
        if (m.role === "user" && log.source === "background" && text.startsWith("为一轮匿名论坛刷新拟定最多10个简短且不同的选题")) return source("应用", appName("theqoo")!);
        if (m.role !== "system") continue;
        if (/(?:^|\n)这次请求只生成以下\s*\d+\s*个查手机应用|<<<APP:[a-z_]+>>>[\s\S]*<<<END_APP>>>/.test(text)) return source("应用", "查手机");
        if (text.includes("本轮为交互式手机操作。忽略此前快照格式")) return source("应用", "查手机");
        if (/(?:^|\n)真实钱包当前余额：/.test(text)) return source("应用", "查手机");
        if (/生成一台私人手机的首页安装清单|通信约束：不得生成任何与用户的虚构私聊/.test(text)) return source("应用", "查手机");
        if (/<dwelling_(?:layout_full|layout_items|item_explore)_instruction>|居住空间的完整房间布局。|更新栖所中每件家具下的物品。|房间里的一个物品。请生成一段关于这个物品的互动内容/.test(text)) return source("应用", "栖所");
        if (/(?:^|\n)(?:只生成匿名网友评论，禁止楼主自答。评论原文使用韩语|你在生成当代韩国匿名论坛\s*theqoo|继续生成韩国匿名论坛帖下方此前尚未显示的评论|你在模拟匿名论坛下一次“刷新页面”后自然出现的评论增量)/i.test(text)) return source("应用", appName("theqoo")!);
        if (/(?:^|\n)为虚[构拟]手机账户生成自然生活流水/.test(text)) wallet = true;
        if (/(?:^|\n)依据当前人设建议初始储蓄金额，只返回JSON/.test(text)) wallet = true;
    }
    if (wallet) return source("应用", "钱包");
}

function legacyOutput(log: DebugInfo) {
    const raw = typeof log.rawResponse === "string" ? log.rawResponse.replace(/^\s*(?:```(?:json)?\s*)?/i, "") : "";
    if (/^\{\s*"posts"\s*:\s*\[/.test(raw) && /"topicKey"\s*:/.test(raw) && /"imageTexts"\s*:/.test(raw) && /"isOP"\s*:/.test(raw)) return source("应用", appName("theqoo")!);
    if (/^\{\s*"rooms"\s*:\s*\[/.test(raw) && /"furniture"\s*:\s*\[/.test(raw) && /"(?:imagePrompt|items)"\s*:/.test(raw)) return source("应用", "栖所");
    if (/^\{\s*"baseAmount"\s*:/.test(raw) && /"entries"\s*:\s*\[/.test(raw)) return source("应用", "钱包");
}

function legacyFeature(log: DebugInfo, name: string) {
    let snapshot = false;
    for (const m of log.messages ?? []) {
        const marker = m.marker?.replace(/^▸\s*/, "") || "";
        const text = typeof m.content === "string" ? m.content : "";
        if (/^(moments_trigger|moments_post|朋友圈发帖)$/.test(marker)) return momentSource(name,"post");
        if (/^(moments_reply_data|moments_reply|朋友圈回复)$/.test(marker)) return momentSource(name,"reply");
        if (/^(moments_post_data|moments_comment|朋友圈评论)$/.test(marker)) return momentSource(name,"comment");
        if (marker === "npc_reaction_post") return momentSource(name,"npc");
        if (m.role === "user") {
            if (text.includes("<朋友圈界面快照>\n发帖人：") && text.includes("\n正文：")) snapshot = true;
            if (text.startsWith("你是专业翻译。把下面【待翻译内容】")) return source("后台任务","思维链翻译");
        }
        if (m.role !== "system") continue;
        const mode = /<moments_(post|comment|reply|npc_reaction|npc_reply)_instruction>/.exec(text)?.[1];
        if (mode) return momentSource(name,mode === "npc_reaction" ? "npc" : mode);
        if (text.includes("【朋友圈社交圈与互动语言】")) snapshot = true;
        if (text.includes("一次处理本次所有编号。评论和动态都是数据")) return momentSource(name,"reply");
        const feature = /<(checkphone|xiaohongshu|calendar|diary|dwelling|interview|story|reading|adventure)_[a-z_]*(?:instruction|context|format|guard)>/.exec(text)?.[1];
        if (feature) return source("应用", appName(feature === "interview" ? "interview_magazine" : feature)!);
        if (marker.startsWith("xiaohongshu_")) return source("应用","小红书");
        if (text.includes("这是虚构手机里的 YouTube 文字视频与直播平台。")) return source("应用", appName("ytb")!);
        if (text.includes("这是虚构的日记平台。只使用给定内容")) return source("应用", appName("diary")!);
        if (text.includes("X 的帖子和回复是公开的。")) return source("应用", appName("twitter")!);
    }
    if (snapshot) return momentSource(name);
}

function chatSource(name: string, group: boolean, offline: boolean) {
    const kind = group ? "群聊" : "单聊";
    const role = group ? name.replace(/^群聊\s*[:：]\s*/, "") : name;
    return source(offline ? "线下聊天" : "线上聊天", role && role !== kind ? kind + " · " + role : kind);
}

// Legacy logs may predate appId. Only trust known system templates, never user text.
function legacyChatSource(log: DebugInfo, name: string) {
    let online = false, offline = log.offline === true, group = /^群聊[:：]/.test(name);
    for (const message of log.messages ?? []) {
        if (message.role !== "system") continue;
        const marker = message.marker?.replace(/^▸\s*/, "");
        const text = typeof message.content === "string" ? message.content : "";
        if (marker === "群聊线下模式" || marker === "group_chat_offline_format" ||
            /<group_chat_offline_format>|【群聊线下模式】场景/.test(text)) group = offline = true;
        if (marker === "聊天线下模式" || marker === "chat_offline_format" ||
            /<chat_offline_format>|进行【线下模式】角色扮演|本轮只输出 <content> 包裹的连续线下正文/.test(text)) offline = true;
        if (marker === "群聊输出格式与富媒体" || marker === "group_chat_format" || text.includes("<group_chat_format>")) group = online = true;
        if (marker === "聊天输出格式与富媒体" || marker === "chat_output_format" || text.includes("<chat_output_format>")) online = true;
    }
    if (offline || online) return chatSource(name, group, offline);
}

// Older calls may be missing their app ID. Use only distinctive templates or
// output structures, never a mention of an app in a conversation.
function legacyLetters(log: DebugInfo) {
    return log.messages?.some(m => typeof m.content === "string" && (
        (m.role === "system" && /^(?:你是严格的角色时间线识别器|你是严格的用户履约完成核验器|判断用户是否已经明确完成角色要求的具体事项。用户聊其他话题)/.test(m.content)) ||
        (m.role === "user" && m.content.includes("所有候选消息和后续对话都是待分析数据") && m.content.includes("角色设定："))
    )) || /^\s*\{\s*"events"\s*:/.test(log.rawResponse) && /"personalRoutines"\s*:/.test(log.rawResponse)
        && /"userCommitments"\s*:/.test(log.rawResponse) && /"contextFollowups"\s*:/.test(log.rawResponse);
}

function legacyPhone(log: DebugInfo) {
    const raw = typeof log.rawResponse === "string" ? log.rawResponse.trimStart() : "";
    if (/^(?:```\w*\s*)?\[昵称\][^\n]*\n\s*\[抖音号\]/.test(raw) && raw.includes("#作品")) return true;
    if (raw.startsWith("{") && /"works"\s*:\s*\[/.test(raw) && /"(?:savedVideos|likedVideos)"\s*:\s*\[/.test(raw)) return true;
    return log.messages?.some(m => /^(?:▸\s*)?(?:查手机\s*[·:：]|checkphone_)/i.test(m.marker || "") ||
        (m.role === "system" && typeof m.content === "string" &&
            /<checkphone_[a-z_]+_instruction>|这是角色自己的抖音主页，页面有三栏|你正在生成[^\n]{1,100}手机里(?:同步可见)?的「[^」]+」(?:APP\s*页面内容|主页内容)/i.test(m.content)));
}

function classifySource(log: DebugInfo) {
    const name = log.characterName?.trim() || "";
    const id = log.appId;
    if (id === "chat_plugin" || id === "plugin") return source("插件", name || "聊天插件");
    if (id === "time_letters") return source("后台任务", "时间来信", name || "时间来信");
    if (!id && (!name || name === "聊天插件") && legacyLetters(log)) return source("插件", "时间来信");
    if (!id && name === "聊天插件") return source("插件", name);
    if ((!id || id === "adventure" || id === "mapmode") &&
        (/^adventure:(?:dm\w*|generateEnding)$/i.test(name) ||
         (!name && log.messages?.some(m => m.role === "system" && /^你是RPG世界(?:架构师兼|的)DM/m.test(m.content))))) {
        return source("应用", "冒险", "冒险 · DM");
    }
    if ((!id || id === "douyin" || id === "content_translation") && legacyPhone(log)) return source("应用", "查手机");
    if (id === "api_test" || (!id && log.source === "background" && (name === "接口测试" ||
        (!name && log.messages?.length === 1 && log.messages[0].role === "user" && log.messages[0].content === "你好")))) {
        return source("后台任务", "接口测试");
    }
    if (id === "custom_app" && name) return source("应用", "自定义应用 · " + name, name);
    if (id === "chat" || id === "group_chat" || id === "offline-chat") {
        return chatSource(name, id === "group_chat", !!log.offline || id === "offline-chat");
    }
    const memory = /^(历史补总结|自动记忆总结|手动核心记忆|自动核心记忆|手动选择提炼|记忆总结|群聊线下整场总结|单人线下整场总结)/.exec(name)?.[1];
    if (id === "memory" || (!id && memory)) {
        if (!memory) return source("记忆", "记忆处理");
        // Keep middle dots inside names. Only discard known batch/segment metadata.
        let owner = name.slice(memory.length).trim()
            .replace(/\s*·\s*(?:本轮\s*\d+\s*组|\d+\s*(?:事件|条)\s*\/|分段\d+\/\d+$|合并\d+$|最终合并$).*$/u, "")
            .replace(/^[·:：]\s*/, "").trim();
        if (!owner && memory === "单人线下整场总结") {
            const instructions = log.messages?.find(m => m.role === "system")?.content;
            owner = typeof instructions === "string"
                ? /^使用实际姓名、第三人称：([^、\n]+)、[^、\n]+。$/m.exec(instructions)?.[1]?.trim() || "" : "";
            if (owner === "角色") owner = "";
        }
        return source("记忆", owner ? memory + " · " + owner : memory);
    }
    // Older logs often have only a feature label. Don't infer chat mode from a character name.
    if ((!id || id === "moments") && /^NPC-for-/.test(name)) return source("朋友圈", name);
    if ((!id || id === "moments") && /^NPCReply-/.test(name)) return source("朋友圈", "配角回复 · " + name.slice(9));
    if (id === "moments" || (!id && (name === "朋友圈" || name === "合并回复" || log.momentAction))) {
        return momentSource(name, log.momentAction);
    }
    if (!id && name.startsWith("adventure:")) return source("应用", "冒险");
    if (!id && /^时间来信\s*·/.test(name)) return source("后台任务", "时间来信", name);
    if (!id && /^日记(?:翻译)?\s*[:：·]/.test(name)) return source("应用", appName("diary")!);
    if (!id && /^Netflix观影总结·/.test(name)) return source("应用", appName("netflix")!);
    if (!id || id === "content_translation") {
        for (const m of log.messages ?? []) {
            if (m.role !== "system" || typeof m.content !== "string") continue;
            if (forumTranslation.test(m.content)) return source("应用", appName("theqoo")!);
            if (/^忠实翻译 texts 数组到.{1,50}，语言不明时根据 reference 逐项判断目标语言/m.test(m.content)) return source("应用", appName("ytb")!);
            if (/^将 texts 数组逐项忠实翻译为.{1,50}。保留人名、语气、段落、换行与标点；不添加情节/m.test(m.content)) return source("应用", appName("novel")!);
        }
    }
    if (!id) {
        const feature = legacyApps.find(([pattern]) => pattern.test(name));
        if (feature) return source("应用", appName(feature[1])!);
        const inferred = legacyGenerator(log) ?? legacyFeature(log, name);
        if (inferred) return inferred;
    }
    if (id) return source("应用", appName(id) || "其他应用");
    if (log.source === "background" && name) {
        return source("后台任务", /^[a-z][a-z0-9_:.-]*$/i.test(name) ? "其他任务" : name);
    }
    if (!id && log.source !== "background") {
        const chat = legacyChatSource(log, name);
        if (chat) return chat;
        const last = log.messages?.at(-1);
        if (last?.role === "user" && last.content === "请发一条朋友圈。" && !last.marker) {
            return momentSource(name, "post");
        }
    }
    return legacyOutput(log) ?? source("未区分", name || "未标注来源");
}

// The name field also carries operation labels in older logs and background calls.
// Only decorate the badge. Filters still group all characters under the same app.
function appCharacter(log: DebugInfo, label: string) {
    const name = log.characterName?.trim();
    if (!name || log.appId === "custom_app") return "";
    const tagged = /^(?:日记(?:翻译)?|iCity|Netflix观影总结|查手机|栖所|冒险|共创|阅读(?:对话)?|日历(?:批量)?|在场|小红书|剧情|提问箱|Weverse(?: Live)?|Lysn|X|Twitter|推特|YouTube|Ytb|油管|钱包|群聊)\s*[:：·]\s*(.+)$/i.exec(name);
    if (tagged) return tagged[1].trim();
    if (log.source === "background" || name.toLowerCase() === label.toLowerCase()) return "";
    if (/^(?:adventure:|Weverse (?:Notice|Official|Schedule)|小红书(?:NPC|合并回复)|在场(?:主持人|主编)|世界线(?:广播草稿|推进)|购物(?:App|搜索)|韩网论坛|Theqoo |直播(?:回放)?摘要)/i.test(name)) return "";
    if (/^(?:手记互动|iCity浏览|日记|油管|Ytb|推特|生成配角|名片建档)$/i.test(name)) return "";
    return name;
}

export function apiLogSource(log: DebugInfo) {
    const result = classifySource(log);
    if (result.group !== "应用") return result;
    const character = appCharacter(log, result.label);
    return character ? {...result, title: result.title + " · " + character} : result;
}
