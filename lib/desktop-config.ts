import type { CustomAppIconId } from "@/lib/custom-app-types";

export type IconId =
  | "browser"
  | "chat"
  | "photos"
  | "weverse"
  | "ytb"
  | "netflix"
  | "lysn"
  | "sms"
  | "phone"
  | "twitter"
  | "theqoo"
  | "question_box"
  | "diary"
  | "music"
  | "reading"
  | "story"
  | "game"
  | "appmarket"
  | "xiaohongshu"
  | "dwelling"
  | "checkphone"
  | "shopping"
  | "calendar"
  | "worldline"
  | "interview_magazine"
  | "mapmode"
  | "moments"
  | "group_chat"
  | "settings"
  | "theme"
  | "memory"
  | "resource_hub"
  | "characters"
  | "qa"
  | "novel";

// 桌面文件夹：以 folder: 前缀的 id 伪装成图标占一个格子参与拖拽/换页，
// 内容（名字 + 成员图标）另存 DesktopFolderMap。文件夹不允许进 dock。
export type FolderIconId = `folder:${string}`;

/** Accept saved desktop layouts, themes and launch links from older versions. */
export function currentDesktopIconId(id: string): string {
  if (id === "resources") return "memory";
  if (id === "weibo") return "game";
  if (id === "fortune") return "interview_magazine";
  return id;
}

export function isFolderIconId(id: string): id is FolderIconId {
  return id.startsWith("folder:");
}

export function createFolderIconId(): FolderIconId {
  return `folder:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export type DesktopIconId = IconId | CustomAppIconId | FolderIconId;

export type IconPosition = { id: DesktopIconId; row: number; col: number };

export type IconMeta = {
  id: IconId;
  label: string;
  tone: string;
  placeholder: boolean;
  path?: string;
};

export const PAGE_1_DEFAULT: IconId[] = ["chat", "diary", "music", "calendar", "checkphone", "shopping", "reading", "interview_magazine"];

export const PAGE_2_DEFAULT: IconId[] = [
  "game",
  "appmarket",
  "xiaohongshu",
  "dwelling",
  "story",
  "mapmode",
  "photos",
  "weverse",
  "ytb",
  "lysn", "browser"
];

// 第三页默认图标：右半边 2×2 排布（左半边留给日历组件），位置见 createDefaultDesktopIconLayout
export const PAGE_3_DEFAULT: IconId[] = ["qa", "resource_hub", "sms", "twitter", "phone", "theqoo", "question_box"];

export const DOCK_DEFAULT: IconId[] = ["settings", "theme", "memory", "characters"];

export const ICONS: Record<IconId, IconMeta> = {
  netflix: {id:"netflix",label:"Netflix",tone:"#111114",placeholder:false},
  browser:{id:"browser",label:"浏览器",tone:"#348ce7",placeholder:false},
  novel: {id:"novel",label:"NovelNow",tone:"#333333",placeholder:false},
  chat: { id: "chat", label: "\u804a\u5929", tone: "var(--c-icon-green)", placeholder: false },
  photos: { id: "photos", label: "照片", tone: "var(--c-icon-rose)", placeholder: false },
  weverse: { id: "weverse", label: "Weverse", tone: "var(--c-icon-teal)", placeholder: false },
  ytb: { id: "ytb", label: "Youtube", tone: "#ff263a", placeholder: false },
  lysn: { id: "lysn", label: "Lysn", tone: "#709be5", placeholder: false },
  sms: { id: "sms", label: "信息", tone: "#34c759", placeholder: false },
  phone: { id: "phone", label: "电话", tone: "#34c759", placeholder: false },
  twitter: { id: "twitter", label: "X", tone: "#1d9bf0", placeholder: false },
  theqoo: { id: "theqoo", label: "Theqoo", tone: "#315777", placeholder: false },
  question_box: { id: "question_box", label: "提问箱", tone: "#d9c8fa", placeholder: false },
  diary: { id: "diary", label: "iCity", tone: "var(--c-icon-violet)", placeholder: false },
  music: { id: "music", label: "\u97F3\u4E50", tone: "var(--c-icon-coral)", placeholder: false },
  reading: { id: "reading", label: "\u9605\u8BFB", tone: "var(--c-icon-amber)", placeholder: false },
  story: { id: "story", label: "\u5267\u60C5", tone: "var(--c-icon-story, #8b6f52)", placeholder: false },
  game: { id: "game", label: "游戏", tone: "var(--c-icon-blue)", placeholder: false },
  appmarket: { id: "appmarket", label: "应用市场", tone: "var(--c-icon-teal)", placeholder: false },
  xiaohongshu: {
    id: "xiaohongshu",
    label: "\u5C0F\u7EA2\u4E66",
    tone: "var(--c-icon-rose)",
    placeholder: false
  },
  checkphone: { id: "checkphone", label: "查手机", tone: "var(--c-icon-slate)", placeholder: false },
  dwelling: {
    id: "dwelling",
    label: "栖所",
    tone: "var(--c-icon-rose)",
    placeholder: false
  },
  shopping: { id: "shopping", label: "\u8D2D\u7269", tone: "var(--c-icon-amber)", placeholder: false },
  worldline: { id: "worldline", label: "世界线", tone: "#7189b3", placeholder: false },
  calendar: { id: "calendar", label: "\u65E5\u5386", tone: "var(--c-icon-rose)", placeholder: true },
  interview_magazine: { id: "interview_magazine", label: "在场", tone: "var(--c-icon-lilac)", placeholder: false },
  mapmode: { id: "mapmode", label: "冒险", tone: "var(--c-icon-amber)", placeholder: false },
  moments: { id: "moments", label: "\u670B\u53CB\u5708", tone: "var(--c-icon-lilac)", placeholder: false },
  group_chat: { id: "group_chat", label: "\u7FA4\u804A", tone: "var(--c-icon-teal)", placeholder: false },
  settings: { id: "settings", label: "设置", tone: "var(--c-icon-slate)", placeholder: false },
  theme: { id: "theme", label: "\u4E3B\u9898", tone: "var(--c-icon-violet)", placeholder: true },
  memory: { id: "memory", label: "记忆库", tone: "var(--c-icon-teal)", placeholder: false },
  resource_hub: { id: "resource_hub", label: "资源集市", tone: "var(--c-icon-amber)", placeholder: false },
  characters: {
    id: "characters",
    label: "\u89D2\u8272",
    tone: "var(--c-icon-lilac)",
    placeholder: false,
    path: "/characters"
  },
  qa: { id: "qa", label: "工坊", tone: "var(--c-icon-qa, #4a505c99)", placeholder: false },
};

