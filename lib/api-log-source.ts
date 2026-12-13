import type { DebugInfo } from "./api-log-store";
import { ICONS, type IconId } from "./desktop-config";

const names: Record<string,string> = {
    custom_app:"自定义应用", x:"推特", rednote:"小红书",
    adventure:"冒险", youtube:"油管", ytb:"油管", diary:"日记", icity:"日记", lysn:"泡泡",
    messages:"信息", content_translation:"内容翻译", wallet_base:"钱包", wallet_living:"钱包",
    shopping_search:"购物", "chat-offline-image":"线下图片", cocreate:"共创", notes:"备忘录",
    email:"邮件", "chat-remark":"聊天备注", add_friend:"添加好友", bilibili:"哔哩哔哩",
    douban:"豆瓣", douyin:"抖音", instagram:"照片墙", mascot:"桌面宠物", netflix:"网飞",
    novel:"小说", reddit:"社区论坛", steam:"游戏平台", takeout:"外卖", telegram:"电报",
    theqoo:"韩网论坛", twitter:"推特", vn:"视觉小说", weibo:"微博", weverse:"粉丝社区",
    supporting_character:"生成配角", contact_card:"名片建档",
};
const adventureActions: Record<string,string> = {
    dmScene:"场景生成", dmResolve:"行动判定", agent:"角色行动", generateEnding:"结局生成",
};
const groups = ["线上聊天", "线下聊天", "朋友圈", "应用", "记忆", "后台任务", "未区分"] as const;
type Group = typeof groups[number];

function source(group: Group, label: string, detail = label) {
    const title = group === "应用" && detail === label ? label : group + " · " + detail;
    return {group, label, title, key: JSON.stringify([group, label]), order: groups.indexOf(group)};
}

function appName(id: string) {
    const app = id.startsWith("checkphone_") ? "checkphone" : id.toLowerCase();
    if (Object.hasOwn(names, app)) return names[app];
    const label = ICONS[app as IconId]?.label;
    return label && !/[a-z]/i.test(label) ? label : undefined;
}

// Keep the inactive catalogue separate from selectable sources and their counts.
export const logAppLabels = [...new Set([
    "adventure", "browser", "calendar", "checkphone", "cocreate", "custom_app", "diary",
    "dwelling", "interview_magazine", "lysn", "mascot", "music", "netflix", "notes", "novel",
    "phone", "photos", "question_box", "reading", "shopping", "sms", "story", "theqoo",
    "twitter", "vn", "wallet_base", "weverse", "worldline", "xiaohongshu", "ytb",
].map(appName).filter((name): name is string => !!name))].sort((a,b) => a.localeCompare(b,"zh-CN"));

const legacyApps: [RegExp,string][] = [
    [/^Weverse(?: Live| Notice| Official| Schedule)?(?:[:：·]|$)/i,"weverse"],
    [/^Lysn(?:[:：·]|$)/i,"lysn"], [/^Theqoo(?:[ :：·]|$)/i,"theqoo"],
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
        if (/^查手机·/.test(marker) || marker.startsWith("checkphone_")) return source("应用","查手机");
        if (marker.startsWith("xiaohongshu_")) return source("应用","小红书");
        if (text.includes("X 的帖子和回复是公开的。")) return source("应用","推特");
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

export function apiLogSource(log: DebugInfo) {
    const name = log.characterName?.trim() || "";
    const id = log.appId;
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
    if (name.startsWith("adventure:")) {
        const action = adventureActions[name.slice(10)];
        return source("应用", "冒险", action ? "冒险 · " + action : "冒险");
    }
    if (/^时间来信\s*·/.test(name)) return source("后台任务", "时间来信", name);
    if (!id || id === "diary") {
        const diary = /^日记(翻译)?\s*[:：·]\s*(.+)$/.exec(name);
        if (diary) return source("应用", "日记", (diary[1] ? "日记翻译" : "日记") + " · " + diary[2]);
    }
    if (/^Netflix观影总结·/.test(name)) return source("应用", "网飞", name.replace("Netflix","网飞"));
    if (!id) {
        const feature = legacyApps.find(([pattern]) => pattern.test(name));
        if (feature) return source("应用", appName(feature[1])!);
        const inferred = legacyFeature(log, name);
        if (inferred) return inferred;
    }
    if (id) {
        const label = appName(id) || "其他应用";
        const role = log.source === "chat" && name && !/[a-z]/i.test(name) && !name.startsWith(label);
        return source("应用", label, role ? label + " · " + name : label);
    }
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
    return source("未区分", name || "未标注来源");
}
