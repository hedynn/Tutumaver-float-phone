import type { DebugInfo } from "./api-log-store";
import { ICONS, type IconId } from "./desktop-config";

const names: Record<string,string> = {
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

export function apiLogSource(log: DebugInfo) {
    const name = log.characterName?.trim() || "";
    const id = log.appId;
    if (id === "chat" || id === "group_chat" || id === "offline-chat") {
        const kind = id === "group_chat" ? "群聊" : "单聊";
        return source(log.offline || id === "offline-chat" ? "线下聊天" : "线上聊天", name ? kind + " · " + name : kind);
    }
    const memory = /^(?:历史补总结|自动记忆总结|手动核心记忆|自动核心记忆|手动选择提炼|记忆总结)·/.test(name);
    if (id === "memory" || (!id && memory)) {
        const label = name.replace(/·\d+(?:事件|条)\/\d+估算Token$/u, "") || "记忆处理";
        return source("记忆", label, name.replace(/估算Token$/u, "估算词元") || label);
    }
    // Older logs often have only a feature label. Don't infer chat mode from a character name.
    if (/^NPC-for-/.test(name)) return source("朋友圈", name);
    if (/^NPCReply-/.test(name)) return source("朋友圈", "配角回复 · " + name.slice(9));
    if (id === "moments") {
        if (name === "合并回复" && log.momentAction === "reply") return source("朋友圈", name);
        const action = log.momentAction === "post" ? "发帖" : log.momentAction === "comment" ? "评论" :
            log.momentAction === "reply" ? "回复" : "动态互动";
        return source("朋友圈", name && name !== "朋友圈" ? action + " · " + name : action);
    }
    if (name.startsWith("adventure:")) {
        const action = adventureActions[name.slice(10)];
        return source("应用", "冒险", action ? "冒险 · " + action : "冒险");
    }
    if (/^时间来信\s*·/.test(name)) return source("后台任务", "时间来信", name);
    if (/^日记·/.test(name)) return source("应用", "日记", name);
    if (/^Netflix观影总结·/.test(name)) return source("应用", "网飞", name.replace("Netflix","网飞"));
    if (id || /^youtube$/i.test(name)) {
        const label = appName(id || name) || "其他应用";
        const role = log.source === "chat" && name && appName(name) !== label && !name.startsWith("checkphone_");
        return source("应用", label, role ? label + " · " + name : label);
    }
    if (log.source === "background" && name) {
        return source("后台任务", /^[a-z][a-z0-9_:.-]*$/i.test(name) ? "其他任务" : name);
    }
    return source("未区分", name || "未标注来源");
}
