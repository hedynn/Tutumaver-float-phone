"use client";

import { checkPhoneHistoricalDisplayDay, checkPhoneRecordDate, sortCheckPhoneRecords } from "@/lib/checkphone-record-date";
import { usePhoneHistory } from "./checkphone-history";
import "@/styles/reader-pages.css";
import { BrowserApp } from "@/components/browser/browser-app";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useCallback, useState } from "react";
import { useCheckPhoneRefresh } from "@/lib/checkphone-refresh-tracker";
import { CloudSun, House, TrainFront, Plane, Package, Landmark, Building2, BriefcaseBusiness, Ticket, BookOpen, Headphones, Gamepad2, Languages, Microscope, PawPrint, CalendarDays, Thermometer, Lightbulb, TriangleAlert, Wind, CloudRain, Fan, KeyRound, Waves, MapPin, DoorOpen, SquareParking, Navigation2, Film, Shield, HeartPulse, Utensils, Scale, TrendingUp, GraduationCap, Trophy, MessageCircle, ShoppingBag, Mountain, Box, Newspaper, Bookmark, Clock, Globe, RefreshCw, Trash2, Search, ChevronRight, X } from "lucide-react";
import { CheckPhoneBilingualText } from "@/components/checkphone/checkphone-bilingual-text";
import { CheckPhoneDebugErrorCard } from "@/components/checkphone/checkphone-debug-error-card";
import { normalizeBilingualTextInput } from "@/lib/bilingual-text";
import { splitCheckPhoneBilingualDisplay } from "@/lib/checkphone-bilingual-display";
import { ConfirmDialog } from "@/components/ui";
import type { Character } from "@/lib/character-types";
import type { CheckPhoneBrowserPayload, CheckPhoneSnapshot } from "@/lib/checkphone-config";
import { generateCheckPhoneBrowser } from "@/lib/checkphone-engine";
import { clearPhoneSnapshot, loadPhoneSnapshot, savePhoneSnapshot } from "@/lib/checkphone-storage";
import { chooseCheckPhoneBrowserTheme, getCheckPhoneMapHeadline, recoverCheckPhoneBrowserHeadline, splitCheckPhoneMapParagraph } from "@/lib/checkphone-browser-presentation";

type CheckPhoneBrowserPageProps = { character: Character; onBack: () => void };

type BrowserTab = "history" | "bookmarks";

function SpeedMark({ size = 24 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M1 17 8 7h3L4 17zm5 0 7-10h4l-7 10zm6 0 7-10h5l-7 10z"/>
  </svg>;
}

const extensions = {
  weather: { name:"气象台", section:"天气预报", layout:"compact", icon:CloudSun, color:"#245378", match:/\b(?:weather|nmc|cma|forecast|meteo|accuweather)\b|气象|天气|寒潮预警|降温预警|空气质量指数|台风路径|降雨雷达/i },
  home: { name:"居家手册", section:"智能家居", layout:"compact", icon:House, color:"#355954", match:/\b(?:smarthome|homekit|homeassistant|mijia)\b|智能家居|智能门锁|智能家电|地暖温控|新风系统|家电说明|设备配网|全屋智能/i },
  transit: { name:"公共交通", section:"线路查询", layout:"compact", icon:TrainFront, color:"#006b62", match:/\b(?:transit|metro|subway|railway|rail|12306|bus|train)\b|高铁|铁路|列车|火车票|公交|地铁|城际班车|首末班车|轨道交通/i },
  aviation: { name:"航旅服务", section:"航班动态", layout:"compact", icon:Plane, color:"#20458c", match:/\b(?:flights?|airport|airline|aviation)\b|航班|机场|航空公司|机票|值机|行李托运/i },
  parcel: { name:"物流查询", section:"运送进度", layout:"compact", icon:Package, color:"#945023", match:/\b(?:kuaidi100|express|courier|logistics|tracking|fedex|dhl)\b|查件|快递|物流跟踪|包裹查询|运单|寄件/i },
  civic: { name:"政务服务", section:"办事指南", layout:"compact", icon:Landmark, color:"#813536", match:/\b(?:gov|government|civic)\b|政务|公安局|办事指南|社保|公积金|居住证|出入境|户籍|办事大厅|税务局/i },
  housing: { name:"城市居所", section:"房屋信息", layout:"compact", icon:Building2, color:"#386455", match:/\b(?:housing|realty|lianjia|rentals?|anjuke|property)\b|租房|二手房|房源|楼盘|户型图|整租|合租|房产|物业通知/i },
  jobs: { name:"职位广场", section:"招聘信息", layout:"compact", icon:BriefcaseBusiness, color:"#175958", match:/\b(?:jobs?|career[s]?|zhipin|recruit|linkedin|indeed)\b|招聘|求职|简历|面试经验|岗位职责|实习岗位|校招|招考/i },
  events: { name:"城市现场", section:"展演日历", layout:"compact", icon:Ticket, color:"#825743", match:/\b(?:tickets?|events?|damai|exhibition|museum)\b|演唱会|音乐节|音乐会|剧院|展览|展讯|博物馆|美术馆|演出|票务|舞剧|芭蕾舞团/i },
  books: { name:"书页", section:"阅读与书目", layout:"compact", icon:BookOpen, color:"#725337", match:/\b(?:books?|library|novels?|qidian|weread)\b|图书馆|书评|书单|读书笔记|小说|出版社|书摘|文学|诗集|连载/i },
  audio: { name:"声音档案", section:"音乐与播客", layout:"compact", icon:Headphones, color:"#6e536b", match:/\b(?:music|podcasts?|spotify|audio|soundcloud)\b|歌单|唱片|专辑|播客|乐评|歌词|有声书|作曲家|古典音乐/i },
  games: { name:"游戏手册", section:"游戏与攻略", layout:"compact", icon:Gamepad2, color:"#4c607b", match:/\b(?:games?|gaming|steam|playstation|nintendo|ign)\b|游戏|电竞|主机攻略|通关|副本攻略|版本前瞻/i },
  dictionary: { name:"词典", section:"词义与用法", layout:"compact", icon:Languages, color:"#315d84", match:/\b(?:dictionary|dict|translate|youdao|deepl|wiktionary)\b|词典|字典|词条|释义|翻译|例句|近义词|单词查询/i },
  research: { name:"学术文库", section:"研究资料", layout:"compact", icon:Microscope, color:"#344564", match:/\b(?:scholar|arxiv|cnki|pubmed|doi|researchgate|journalpapers)\b|论文|文献|研究摘要|期刊|知网|学术研究|研究报告/i },
  pets: { name:"伴侣动物", section:"宠物照护", layout:"compact", icon:PawPrint, color:"#86634f", match:/\b(?:pets?|cats?|dogs?|veterinary)\b|宠物|猫咪|犬猫|猫粮|狗粮|兽医|幼犬|养猫|养狗/i },
  calendar: { name:"日历", section:"节气与假日", layout:"compact", icon:CalendarDays, color:"#953930", match:/\b(?:calendar|almanac|holidays?)\b|日历|万年历|黄历|节气|放假安排|调休安排|农历/i },
} as const;

const sites = {
  ...extensions,
  map: { name: "城市地图", section: "地点与路线", layout: "compact", icon: MapPin, color: "#167c78", match: /\b(?:maps?|amap|parking|directions|navigation|place)\b|地图|导航|停车场|停车入口|路线规划|导航位置|停车指引/i },
  film: { name: "银幕志", section: "影视评论", layout: "center", icon: Film, color: "#171717", match: /\b(?:movies?|cinema|films?|imdb|tv)\b|电影|影评|剧评|剧情解析|恐怖片|电视剧|影视/i },
  military: { name: "国防资料库", section: "军事资料", layout: "compact", icon: Shield, color: "#1d2c4d", match: /\b(?:mil|military|defense|army)\b|军事|军队|国防|军训|部队|作战训练/i },
  health: { name: "健康读本", section: "健康科普", layout: "compact", icon: HeartPulse, color: "#0c756b", match: /\b(?:health|medical|hospital|clinic|medicine)\b|医疗|健康|经期|月经|宫寒|医院|医学|疾病|诊疗/i },
  food: { name: "寻味江城", section: "美食餐饮", layout: "paper", icon: Utensils, color: "#bd4c19", match: /\b(?:food|recipe|recipes|dining|restaurant)\b|餐厅|美食|火锅|菜谱|餐饮|餐馆|饮食/i },
  law: { name: "法条笔记", section: "法律资料", layout: "compact", icon: Scale, color: "#203759", match: /\b(?:law|legal|court)\b|法律|法规|法院|民法典|律师|诉讼/i },
  finance: { name: "市值观察", section: "金融市场", layout: "compact", icon: TrendingUp, color: "#173853", match: /\b(?:finance|stocks?|bank|funds?|invest)\b|财经|金融|股票|基金|银行|理财|证券|汇率/i },
  education: { name: "自习室", section: "学习资料", layout: "paper", icon: GraduationCap, color: "#325a99", match: /\b(?:edu|education|school|course|study)\b|教育|学习资料|学校|大学|课程|高考|考研|教材/i },
  sports: { name: "终场哨", section: "体育赛事", layout: "compact", icon: Trophy, color: "#175847", match: /\b(?:sports?|nba|football|soccer)\b|体育|运动会|联赛|篮球|足球|赛事|网球/i },
  guide: { name: "Auto Guide", section: "用车指南", layout: "compact", icon: SpeedMark, color: "#191b20", match: /\b(?:auto|autos?|cars?|vehicle|automotive|audi)\b|汽车|防冻液|胎压|车主|车型|用车|冬季保养/i },
  social: { name: "社区广场", section: "社区", layout: "center", icon: MessageCircle, color: "#6f607d", match: /\b(?:youtube|bilibili|tiktok|instagram|weibo|reddit|forum|community|social|video)\b|论坛|社交|视频|帖子|社区/i },
  commerce: { name: "FORME", section: "购物指南", layout: "paper", icon: ShoppingBag, color: "#302823", match: /\b(?:commerce|shopping|shop|store|mall|market|amazon|taobao|tmall|jd)\b|淘宝|天猫|京东|购物|旗舰店|商品|优惠/i },
  travel: { name: "山野志", section: "旅行指南", layout: "center", icon: Mountain, color: "#2a5952", match: /\b(?:travel|trip|hotel|flight|booking)\b|旅游|旅行|出游|景区|酒店|机票|景点|民宿/i },
  technology: { name: "折点", section: "技术资料", layout: "compact", icon: Box, color: "#5044cc", match: /\b(?:github|developer|docs|software|technology|tech)\b|科技|数码|软件|代码|编程|开发文档|技术资料/i },
  editorial: { name: "江城日报", section: "资讯", layout: "paper", icon: Newspaper, color: "#9e2721", match: /\b(?:news|journal|times|daily|report)\b|报刊|新闻|资讯|报道|专栏|时政/i },
  neutral: { name: "网页", section: "", layout: "compact", icon: Globe, color: "#525769", match: null },
} as const;

type SafariTheme = keyof typeof sites;
const themes = Object.keys(sites) as SafariTheme[];

function readBrowserText(value: string) {
  const normalized = normalizeBilingualTextInput(value);
  const split = splitCheckPhoneBilingualDisplay(normalized);
  return { title: split?.original ?? normalized, translation: split?.translated };
}

function classifySiteLabels(label: string) {
  const exact = themes.find(key => key !== "neutral" && sites[key].name === label);
  return exact ? [exact] : themes.filter(key => sites[key].match?.test(label));
}

const sameHeading = (a: string, b: string) => !!a && a.normalize("NFKC").trim().toLowerCase() === b.normalize("NFKC").trim().toLowerCase();
const subjectKey = /^(?:文章标题|网页标题|文章题目|标题|主题)$/;
const publisherKey = /^(?:网站名称|站点名称|发布网站|站点)$/;
// Read the opening metadata only, never chapter headings, quotations, or private browsing notes.
function readerMetadata(content: string) {
  const fields: {key:string; value:string}[] = [];
  for (const raw of content.split("\n", 16)) {
    const line = raw.trim();
    if (!line) { if (fields.length) break; else continue; }
    const match = line.match(/^(?:\*\*)?([^：:*#\n]{1,12}?)(?:\*\*)?[：:]\s*(.+)$/);
    if (!match) break;
    fields.push({key:match[1],value:match[2].trim()});
  }
  return fields;
}
function soleField(fields: ReturnType<typeof readerMetadata>, key: RegExp, limit = 120) {
  const values = [...new Set(fields.filter(f => key.test(f.key)).map(f => f.value))];
  return values.length === 1 && values[0].length <= limit ? values[0] : "";
}
const brandLike = (value: string) => !!value && value.length <= 40 &&
  !/指南|如何|为什么|建议|怎么办|须知|公告|推荐|报道|评测|[？?：:；;]/.test(value) &&
  /(?:网(?:站)?|气象台|气象局|日报|晚报|周刊|杂志|出版社|通讯社|服务中心|医疗中心|健康中心|医院|书店|图书馆|门户|平台|频道|地图|导航)$/.test(value);

function identifySite(item: SafariPageItem) {
  let host = "", path = "";
  const raw = item.urlLabel?.trim();
  if (raw && raw !== "未记录网址") {
    try {
      const url = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw);
      host = url.hostname.replace(/^www\./, "");
      path = url.pathname;
    } catch { /* Old records may only contain a display label. */ }
  }
  const title = readBrowserText(item.title).title.trim();
  const content = normalizeBilingualTextInput(item.content || "");
  const fields = readerMetadata(content);
  const savedName = readBrowserText(item.siteTitle || "").title.trim();
  const cleanName = (candidate:string) => /https?:|www\.|[a-z0-9-]+\.[a-z]{2,}\b|^未记录网址$/i.test(candidate)
    || candidate.toLowerCase() === host.split(".")[0]
    || /^(?:网站名称|网页|未知|首页|weather|smart|www|index|home|example|portal|mobile|web|site)$/i.test(candidate) ? "" : candidate;
  const explicitName = cleanName(soleField(fields,publisherKey,64));
  const saved = cleanName(savedName);
  // Old generators sometimes cloned the title into siteTitle. Do not propagate
  // that copy to unrelated pages on the same host as a publisher.
  const independent = sameHeading(saved,title) ? "" : saved;
  const confirmedName = independent || explicitName;
  const name = confirmedName || (brandLike(saved) ? saved : "");
  const category = "categoryLabel" in item ? item.categoryLabel : "";
  const theme = chooseCheckPhoneBrowserTheme({
    title, category, publisher: name, hostname: host, path, content,
  }, classifySiteLabels);
  return {host,path,name,confirmedName,theme};
}

type Identity = ReturnType<typeof identifySite>;

// Legacy recall versions removed the model's address. Show a reserved local
// simulation domain for those missing labels only; never write it to the store
// or treat it as the original website.
function displayBrowserAddress(item: SafariPageItem, site: Identity) {
  if ((item.id?.startsWith("history-simulation:") || item.id?.startsWith("history-period:")) &&
      (!item.urlLabel?.trim() || item.urlLabel === "未记录网址")) {
    return `${site.theme === "neutral" ? "reader" : site.theme}.example`;
  }
  return item.urlLabel;
}


function indexSites(items: SafariPageItem[]) {
  const brands = new Map<string,Set<string>>();
  const records = new Map<SafariPageItem, Identity>();
  for (const item of items) {
    const site = identifySite(item);
    records.set(item,site);
    if (site.confirmedName && site.host && !/^example\.(com|org|net)$/.test(site.host)) {
      const key = site.host+"|"+site.theme;
      const names = brands.get(key) ?? new Set<string>();
      names.add(site.confirmedName);
      brands.set(key,names);
    }
  }
  for (const site of records.values()) {
    const names = brands.get(site.host+"|"+site.theme);
    if (!site.name && names?.size === 1) site.name = [...names][0];
  }
  return records;
}

// One title decision for list, sharing, and both reader layouts. No saved record is rewritten.
function readReaderTitle(item: SafariPageItem, site: Identity) {
  const saved = readBrowserText(item.title);
  const raw = saved.title.trim();
  const body = normalizeBilingualTextInput(item.content || "").trim();
  const fields = readerMetadata(body);
  const explicitTitle = soleField(fields, subjectKey);
  let brand = site.name || (site.theme === "neutral" ? site.host && !/example/.test(site.host) ? site.host : "网页摘录" : sites[site.theme].name);
  let title = raw;
  if (!saved.translation) {
    // Legacy weather records used a composite title. Only remove a whole station/brand,
    // not an article title which merely mentions it. Keep the existing smart-home prefix.
    const chunks = raw.split(/\s+[-–—|｜]\s+|[｜丨]/).map(v=>v.trim()).filter(Boolean);
    const source = chunks.length > 1 ? chunks.find(v=>sameHeading(v,site.name) ||
      (site.theme === "weather" && /(?:气象台|气象局|气象中心|天气网)$/.test(v) && brandLike(v))) : undefined;
    const place = site.theme === "home" ? raw.match(/^(.{2,18}(?:公馆|公寓|花园|小区|家园|府邸|住宅|社区))\s+/)?.[1] : undefined;
    if (source) { brand = source; title = chunks.filter(v=>!sameHeading(v,source)).join(" · ") || raw; }
    else if (place) { brand = site.name || place; title = brand === place ? raw.slice(place.length).trim() : raw; }
    else if (!splitCheckPhoneBilingualDisplay(body)) {
      const known = recoverCheckPhoneBrowserHeadline(raw, site.name, site.theme, body, site.path);
      const pageLike = !site.path || /^\/(?:index(?:\.[a-z0-9]+)?|home|faq|help)?\/?$/i.test(site.path);
      const clonedTitle = sameHeading(raw,readBrowserText(item.siteTitle || "").title);
      const namedArticle = soleField(fields,/^(?:文章标题|网页标题|文章题目)$/);
      const publisherTitle = (clonedTitle && !!namedArticle && namedArticle === explicitTitle) || sameHeading(raw,site.name) || sameHeading(raw,sites[site.theme].name)
        || (!site.name && brandLike(raw) && (site.theme === "weather" || site.theme === "military"));
      // Some portal roots save a long-form name as the tab title, rather than the
      // current channel. Require both an exact listed alias and an explicit named channel.
      const station = soleField(fields,publisherKey,64);
      const samePortal = sameHeading(raw,site.name) || (/信息网$/.test(raw) && sameHeading(raw.replace(/信息网$/, "网"),site.name));
      const channel = samePortal && station.startsWith(raw) ? station.slice(raw.length).trim() : "";
      if (/^[^：:；;。！？?\n]{1,24}(?:专栏|频道|栏目|专区)$/.test(channel)) title = channel;
      else if (known !== raw) title = known;
      else if (publisherTitle && !pageLike && explicitTitle && !sameHeading(explicitTitle,raw)) title = explicitTitle;
      else if (publisherTitle && !pageLike && site.theme === "weather") {
        const region = soleField(fields,/^(?:地点|预报地点|预报地区|预报区域)$/,48);
        const period = soleField(fields,/^(?:预报时段|预报时效|预报日期)$/,56);
        if (region && period) title = region+"天气预报 · "+period;
      }
      if (!site.name && title !== raw && (known !== raw || brandLike(raw) || clonedTitle)) brand = raw;
    }
  }
  // When there is no separate article title, the saved name stays the H1; don't echo it above.
  return {title, translation:saved.translation, masthead:sameHeading(brand,title) ? "" : brand};
}

function readerBody(item: SafariPageItem, headings: ReturnType<typeof readReaderTitle>) {
  const body = normalizeBilingualTextInput(item.content || "").trim();
  if (body === normalizeBilingualTextInput(item.title).trim()) return "";
  if (headings.translation || splitCheckPhoneBilingualDisplay(body)) return body;
  const lines = body.split("\n");
  const fields = readerMetadata(body);
  let lead = true;
  return lines.filter((line,i)=>{
    if (i === 0 && /^#{1,6}\s+/.test(line) && sameHeading(line.replace(/^#{1,6}\s+/, ""),headings.title)) return false;
    if (!lead) return true;
    if (i >= fields.length) { lead = false; return true; }
    const f = fields[i];
    return !(subjectKey.test(f.key) && sameHeading(f.value,headings.title) || publisherKey.test(f.key) && sameHeading(f.value,headings.masthead || headings.title));
  }).join("\n").trim();
}

function SiteIcon({ theme }: { theme: SafariTheme }) {
  const { icon: Icon, color } = sites[theme];
  return <span className="cp-safari-favicon" style={{ color, backgroundColor: color + "10" }}><Icon size={18} aria-hidden /></span>;
}

const svg=(h:number,s:string)=>'<svg class="scene" viewBox="0 0 393 '+h+'" xmlns="http://www.w3.org/2000/svg">'+s+'</svg>',rep=(n:number,f:(i:number)=>string)=>Array.from({length:n},(_,i)=>f(i)).join('')
const map=svg(194,`<rect width="393" height="194" fill="#edebe5"/><path fill="#d7e4c9" d="M31 77l59-21 11 33-59 22ZM206 0h60l-17 25-45-7ZM306 129l35-16 22 46-35 17Z"/><path stroke="#b4d5e8" stroke-width="30" fill="none" d="M347 -19C254 60 341 93 210 128Q139 145 111 200"/><g stroke="white" fill="none"><path stroke-width="5" d="M0 67L198 0M38 0l66 182M110 0l65 182M173 0l70 183M244 -5l-41 116M356 -4l-49 186M0 143L254 54 400 95M0 181L232 97M215 185L400 114M-2 76L21 118 37 179M311 -4L397 47"/><path stroke-width="9" d="M0 99L249 19 400 62M68 -5l71 194M255 0l19 184M-5 157l403 14"/><g transform="translate(196 88)"><ellipse cx="0" cy="15" rx="6.5" ry="2.1" fill="#233f39" opacity=".18" stroke="none"/><path d="M0 14.5C-3.5 10.8-11.5 2.8-11.5-4.3a11.5 11.5 0 0 1 23 0C11.5 2.8 3.5 10.8 0 14.5Z" fill="#347e78" stroke-width="1.7" stroke-linejoin="round"/><circle cx="0" cy="-4.3" r="4" fill="white" stroke="none"/></g></g>`)
const car=svg(102,`<g fill="none" stroke="#505052" stroke-width="1.3"><path d="M98 6v87M290 6v87M48 21h296M33 81h327M42 26v51m-4-4 4 4 4-4M38 30l4-4 4 4"/><g stroke="#f4f4f4" stroke-linejoin="round"><path d="M76.5 68L57 65 55 54 60 49 60 36 95 34Q155 5 215 19L256 37Q303 40 328 50L336 66 331 70H312M120 71H269M76.5 69a21.5 21.5 0 0 1 43 0M268.5 69a21.5 21.5 0 0 1 43 0M110 36Q156 11 212 23L239 37Z M168 20L164 36 168 59M234 37l4 22 M121 62l144-3 M128 38h12 M215 38h13 M60 50l20 1 M303 46l20 8h-12Z"/>${[98,290].map(x=>'<g transform="translate('+x+' 64)"><circle r="16.5"/><circle r="9.5"/><path d="M-5 0H5M0-5V5"/></g>').join('')}</g></g>`)
const mountain=svg(189,`<rect width="393" height="189" fill="#e1eee7"/><circle cx="291" cy="63" r="32" fill="#ed9263"/><path d="M0 94L69 42l67 71 63-52 98 66 96-61v128H0" fill="#8eb3a6"/><path d="M0 143L101 74l115 78 78-48 99 19v80H0" fill="#486e62"/><path d="M0 122Q133 211 265 146T393 108v90H0" fill="#184d46"/>${rep(18,i=>'<path fill="none" stroke="#fff" opacity=".32" d="M-10 '+(i*6-30)+'q69 74 104 18t110 6"/>')}`)
const scarf=svg(225,`<rect width="393" height="225" fill="#edeae5"/><g transform="rotate(-19 196 110)">${rep(2,i=>'<g transform="translate('+(120+i*49)+' '+(25+i*6)+')"><rect width="110" height="159" rx="5" fill="'+(i?'#965a44':'#5d3d33')+'"/>'+rep(29,j=>'<path d="M'+j*3.8+' 150v31" stroke="#814535" stroke-width="2"/>')+rep(15,j=>'<path d="M0 '+(10*j+6)+'h109" stroke="#edb996" stroke-width="3" opacity=".45"/>')+'</g>')}<rect x="229" y="124" width="39" height="21" fill="#fff8ed"/></g>`)
const scenes: Partial<Record<SafariTheme,string>> = { map, guide:car, travel:mountain, commerce:scarf,
technology:svg(138,'<rect width="393" height="138" fill="#161632"/>'+rep(95,i=>'<path d="M'+(9+i*4)+' 69v'+(53*Math.sin(i*.41)*Math.sin(i*2))+'" stroke="#b0abff" stroke-width="2.7"/>')),
education:svg(162,'<rect width="393" height="162" fill="#d4e6f2"/><path fill="#809aaa" d="M0 140l393-48v72H0z"/><circle cx="262" cy="70" r="10"/><path d="M262 80v33" stroke="#ba422c" stroke-width="19"/><path d="M131 0v162M262 0v162M0 54h393M0 108h393" stroke="white" fill="none"/>') };
const layouts: Partial<Record<SafariTheme,string>> = {film:"movie", health:"health", map:"map", military:"mil", food:"food", editorial:"news", guide:"auto", technology:"tech", commerce:"shop", travel:"travel", law:"law", finance:"finance", education:"edu", sports:"sports" };

type PageBlock = { type: "paragraph" | "heading"; text: string } | { type: "list"; items: string[] };

function browserPageBlocks(content: string): PageBlock[] {
  const normalized = normalizeBilingualTextInput(content);
  // Avoid separating a shared bilingual translation from its original.
  if (splitCheckPhoneBilingualDisplay(normalized)) return [{ type: "paragraph", text: normalized }];
  const blocks: PageBlock[] = [];
  let lines: string[] = [];
  const flush = () => {
    if (lines.length) blocks.push({ type: "paragraph", text: lines.join("\n") });
    lines = [];
  };
  for (const line of normalized.split(/\r?\n/)) {
    const heading = line.match(/^\s*#{2,6}\s+(.+)$/);
    const bullet = line.match(/^\s*[-•]\s+(.+)$/);
    if (heading) {
      flush();
      blocks.push({ type: "heading", text: heading[1] });
    } else if (bullet) {
      flush();
      const last = blocks[blocks.length - 1];
      if (last?.type === "list") last.items.push(bullet[1]);
      else blocks.push({ type: "list", items: [bullet[1]] });
    } else if (line.trim()) lines.push(line);
    else flush();
  }
  flush();
  return blocks;
}

type SafariPageItem = CheckPhoneBrowserPayload["history"][number] | CheckPhoneBrowserPayload["bookmarks"][number];

function getReaderNotes(item: SafariPageItem) {
  const notes = "createdAt" in item
    ? [{ label: "浏览情境", value: item.context }, { label: "当时想法", value: item.innerThought }]
    : [{ label: "收藏原因", value: item.reason }];
  const visibleNotes = notes.filter(note => note.value?.trim());
  if (!visibleNotes.length) return undefined;
  return {
    title: "createdAt" in item ? "浏览心声" : "收藏原因",
    content: <dl>{visibleNotes.map(note => <div key={note.label}>
      {"createdAt" in item && <dt>{note.label}</dt>}
      <dd><CheckPhoneBilingualText text={note.value} tone="browser" /></dd>
    </div>)}</dl>,
  };
}

function FeatureArt({theme}:{theme:SafariTheme}) {
  if (theme==="audio") return <div className="rf-disc" aria-hidden="true"/>;
  if (theme==="books") return <div className="rf-books" aria-hidden="true">{Array.from({length:16},(_,i)=><i key={i} style={{height:44+(i*37)%39}}/>)}</div>;
  if (theme==="housing") return <svg className="rf-building" viewBox="0 0 360 108" fill="none" stroke="currentColor" aria-hidden="true">
    {[8,68,144,229,290].map((x,i)=><g key={x} transform={`translate(${x} ${[55,21,39,9,46][i]})`}><path d="M0 108V10l17-9h39v107M17 1v107M0 10h56"/>{Array.from({length:7},(_,j)=><path key={j} d={`M22 ${16+j*13}h28v5H22z`}/>)}</g>)}
  </svg>;
  if (theme==="games") return <div className="rf-pixels" aria-hidden="true"/>;
  if (theme==="aviation") return <svg className="rf-flight" viewBox="0 0 360 85" aria-hidden="true">
    <path d="M-4 80Q146-46 364 65" fill="none" stroke="currentColor" strokeDasharray="4 6"/>
    <circle cx="39" cy="50" r="4" fill="currentColor"/><circle cx="323" cy="46" r="4" fill="currentColor"/>
    <g transform="translate(181 2) rotate(47 14 14)"><Plane size={28}/></g></svg>;
  if (theme==="transit") return <svg className="rf-track" viewBox="0 0 360 64" aria-hidden="true">
    <path d="M0 43H133Q146 43 154 33L174 15Q181 8 191 8H360" fill="none" stroke="#f4bc53" strokeWidth="5"/>
    <path d="M0 16H63Q71 16 82 27L97 38Q103 43 120 43H360" fill="none" stroke="currentColor" strokeWidth="5"/>
    {[32,125,196,260,320].map(x=><circle key={x} cx={x} cy={x===32?16:43} r={x===125?8:5} stroke="currentColor" strokeWidth="3" fill="white"/>)}
  </svg>;
  return null;
}

const featureDetail=(line:string)=>line.match(/^([^：:\n]{1,10})[：:]\s*(.+)$/);
const featureText=(value:string)=><CheckPhoneBilingualText text={value} tone="browser"/>;

function FeatureCopy({blocks}:{blocks:PageBlock[]}) {
  return <>{blocks.map((b,i)=>{
    if (b.type==="heading") return <h2 key={i}>{featureText(b.text)}</h2>;
    if (b.type==="list") return <ul key={i}>{b.items.map((v,j)=><li key={j}>{featureText(v)}</li>)}</ul>;
    if (splitCheckPhoneBilingualDisplay(b.text)) return <p key={i}>{featureText(b.text)}</p>;
    const lines=b.text.split("\n");
    return <div key={i} className="rf-copy">{lines.map((v,j)=>{
      const pair=featureDetail(v);
      if (!pair || /^https?$/i.test(pair[1]) || /^\d+$/.test(pair[1])) return <p key={j}>{featureText(v)}</p>;
      return <div className="rf-pair" key={j}><strong>{pair[1]}</strong><div>{featureText(pair[2])}</div></div>;
    })}</div>;
  })}</>;
}

// Only promote unique, explicit opening fields. Leave ambiguous fields and
// translated passages intact in the original body; never infer publication or reply data.
function FeatureArticle({item,site,title,body,label}:{item:SafariPageItem;site:Identity;title:ReturnType<typeof readReaderTitle>;body:string;label:string}) {
  const social=site.theme==="social";
  const fields=splitCheckPhoneBilingualDisplay(body) ? [] : readerMetadata(body);
  const used=new Set<number>();
  function take(key:RegExp,accept=(value:string)=>!!value) {
    const matches=fields.map((field,i)=>({field,i})).filter(({field})=>key.test(field.key));
    if(matches.length!==1 || !accept(matches[0].field.value)) return "";
    used.add(matches[0].i);
    return matches[0].field.value;
  }
  const topic=social ? take(/^(?:话题|社区话题|讨论话题)$/) : "";
  const replies=social ? take(/^(?:回复|回复数|回复数量)$/,v=>/^\d+(?:[,.]\d+)*(?:万|千|[kK])?\s*(?:条|个)?$/.test(v)) : "";
  const date=social ? "" : take(/^(?:发布日期|发表日期|发布时间|发表时间)$/);
  const intro=social ? "" : take(/^(?:导语|摘要|内容简介)$/);
  const category=[title.title,title.masthead,title.translation||"",social ? sites.social.section : "",topic].some(v=>sameHeading(v,label))?"":label;
  const rest=body.split("\n").filter((_,i)=>!used.has(i)).join("\n").trim();
  const blocks=rest?browserPageBlocks(rest):[];
  const missing=!item.content?.trim() && <p>这条记录没有保存网页正文。</p>;
  const sub=title.translation && <div className="rf-sub">{title.translation}</div>;
  const icon=<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M20 10.5c0 4.2-3.6 7.6-8 7.6-1 0-2-.2-2.9-.5L5 19l.8-3.4A7.2 7.2 0 0 1 4 10.5c0-4.2 3.6-7.5 8-7.5s8 3.3 8 7.5Z"/></svg>;
  return <div className="tutuma-reader" style={{"--c":sites[site.theme].color} as CSSProperties}><article className="rf-page" data-kind={site.theme}>
    {social ? <>
      {title.masthead && <div className="rf-forum-brand">{icon}{title.masthead}</div>}
      <div className="rf-forum-main"><div className="rf-thread"><div className="rf-thread-head">
        {category && <div className="rf-index">{category}</div>}
        {topic && ![title.title,title.masthead].some(v=>sameHeading(v,topic)) && <div className="rf-topic">{featureText(topic)}</div>}
        <h1>{title.title}</h1>{sub}
      </div>{(blocks.length>0 || missing) && <div className="rf-post">{missing}<FeatureCopy blocks={blocks}/></div>}
      {replies && <div className="rf-replies">{icon}回复 {replies}</div>}</div></div>
    </> : <>
      <div className="rf-paper-head">
        {title.masthead && <div className="rf-paper-name">{title.masthead}</div>}
        <svg className="rf-paper-art" aria-hidden="true" viewBox="0 0 180 183" fill="none"><path d="M180 0H98L45 56l50 52 85-89z" fill="#e4e4e2"/><path d="m180 0-73 76 14 15 59-60" fill="#d8d9d7"/><path d="m180 42-57 59 39 42 18-20" fill="#e2e3e0"/><path d="M180 47 82 147m98-69-82 84m82-50-61 63" stroke="#d1d2cf"/><path d="m130 0-65 67m77-67-54 56m68-56-50 52" stroke="#f6f6f4" strokeWidth=".8"/></svg>
        <div className="rf-paper-lead">{(category||date) && <div className="rf-paper-meta">{category && <span>{category}</span>}{date && <span>{featureText(date)}</span>}</div>}
        <h1>{title.title}</h1>{sub}{intro && <p className="rf-intro">{featureText(intro)}</p>}</div>
      </div><div className="rf-paper-body">{missing}<FeatureCopy blocks={blocks}/></div>
    </>}
  </article></div>;
}

function ReaderFeature({item,site,title,body}:{item:SafariPageItem;site:Identity;title:ReturnType<typeof readReaderTitle>;body:string}) {
  const {theme}=site;
  const {icon:Icon,section,color}=sites[theme];
  const weather=theme==="weather";
  const smart=theme==="home";
  const {title:headline,masthead:brand}=title;
  const label=("categoryLabel" in item ? item.categoryLabel?.trim() : "") || "";
  const category=/^(?:收藏|资料|其他|未分类)$/.test(label) ? "" : label;
  if (theme==="social" || theme==="neutral") return <FeatureArticle item={item} site={site} title={title} body={body} label={category}/>;
  const blocks=body?browserPageBlocks(body):[];
  // Reflow list-like legacy descriptions only when all their information can be retained.
  const compact=weather || smart;
  const summary=compact && !splitCheckPhoneBilingualDisplay(body) && !body.includes("\n") && body.length<=120 ? body : "";
  const forecast=weather ? summary.match(/^提供([^，。；、]{2,30})的([^。；，]+[、及和][^。；，]+)。?$/) : null;
  const manual=smart ? summary.match(/^((?:\d+[栋幢号楼单元]+)*\d+室)?([^。；，]+[、及和][^。；，]+)的(?:操作指南|使用说明)。?$/) : null;
  const entries=(forecast || manual)?.[2].split(/、|以及|及|和/).map(v=>v.trim()) ?? [];
  const structured=entries.length>1 && entries.every(v=>v.length>0 && v.length<=20 &&
    (weather ? /气温|温度|降水|降雨|风力|风速|风向|预警|湿度|能见度/.test(v) : /门锁|地暖|温控|新风|通风|照明|灯光|用水|热水/.test(v)));
  const topicIcon=(value:string)=>{
    if (/预警/.test(value)) return TriangleAlert;
    if (/降水|降雨|湿度/.test(value)) return CloudRain;
    if (/新风|通风/.test(value)) return Fan;
    if (/风/.test(value)) return Wind;
    if (/门锁/.test(value)) return KeyRound;
    if (/照明|灯光/.test(value)) return Lightbulb;
    if (/用水|热水/.test(value)) return Waves;
    if (/能见度/.test(value)) return CloudSun;
    return Thermometer;
  };
  const route=(theme==="transit"||theme==="aviation") && !title.translation && headline.match(/^(.{1,18}?)\s*(?:→|至|—)\s*(.{1,18})$/);
  return <div className="tutuma-reader" style={{"--c":color} as CSSProperties}>
    <article className="rf-page" data-kind={theme}>
      {compact ? brand && <header><span><Icon size={22}/>{brand}</span></header> : (
        <div className="rf-cover">
          {brand && <div className="rf-brand"><Icon size={18} aria-hidden/>{brand}</div>}
          {theme==="events" && <div className="rf-perf" aria-hidden="true"/>}
          <h1>{route ? <>{route[1]}<span> → </span>{route[2]}</> : headline}</h1>
          {title.translation && <div className="rf-sub">{title.translation}</div>}
          <FeatureArt theme={theme}/>
        </div>
      )}
      <section>
        {compact && <>
          <h1>{headline}</h1>
          {title.translation && <p>{title.translation}</p>}
          {structured && <>
            {forecast && <div className="rf-region"><MapPin size={16}/>{forecast[1]}</div>}
            {manual?.[1] && <div className="rf-unit">{manual[1]}</div>}
            <h2>{weather ? "预报项目" : "操作指南"}</h2>
            <ol className="rf-directory">{entries.map((v,i)=>{
              const SymbolIcon=topicIcon(v);
              return <li key={i}>
                {smart && <small>{String(i+1).padStart(2,"0")}</small>}
                <SymbolIcon size={smart?26:19} strokeWidth={1.5} aria-hidden/>
                {v}
              </li>;
            })}</ol>
          </>}
        </>}
        {!compact && (category||section) && <div className="rf-index">{category||section}</div>}
        {!blocks.length && !item.content?.trim() && <p>这条记录没有保存网页正文。</p>}
        {!structured && <FeatureCopy blocks={blocks}/>}
      </section>
    </article>
  </div>;
}


type EditorialGroup = { heading?: string; blocks: PageBlock[] };

function groupEditorialBlocks(blocks: PageBlock[]) {
  const groups: EditorialGroup[] = [{ blocks: [] }];
  for (const block of blocks) {
    if (block.type === "heading") groups.push({ heading: block.text, blocks: [] });
    else groups[groups.length - 1].blocks.push(block);
  }
  return groups.filter(g => g.heading || g.blocks.length);
}

type EditorialFact = {label: string;value: string};
// Film metadata may use fully qualified labels in the model's saved text.
const movieTitleFields = new Set(["片名","影片名","电影名","影片名称","电影名称"]);
const movieGenreFields = new Set(["类型","题材","影片类型","电影类型","影片题材","电影题材"]);
const movieField = new RegExp(`^\\s*(${[...movieTitleFields,...movieGenreFields].join("|")}|原名|导演|编剧|主演|上映(?:日期|时间)?|片长|制片地区|语言)\\s*[：:]\\s*(\\S.*)$`);
// Only an explicit opening health field can be promoted to a fact row.
const healthField = /^\s*(常见问题|问题焦点|核心问题|主要问题|核心病因|常见病因|病因|常见诱因|主要诱因|诱因|适用人群|适用症状|典型症状|常见症状|主要症状|症状表现|推荐方式|建议方式|护理方式|处理方式|应急处理|紧急处理|急救措施|处理建议|护理原则|护理建议|日常护理建议|日常护理|日常养护|居家护理|重点部位|用药建议|用药注意|禁忌事项|注意事项|就医建议|适用阶段|(?:急性期|恢复期|缓解期|康复期)(?:\s*[（(][^\r\n（）():：]{1,24}[）)])?)\s*[：:]\s*(?![^\r\n]*[|｜])(\S.*)$/;
const restaurantField = /^\s*(地址|营业时间|人均(?:消费)?|菜系|适合|预订方式)[：:]\s*(\S.*)$/;
const recipeField = /^\s*(份量|用时|准备时间|烹饪时间|难度)[：:]\s*(\S.*)$/;
const financeField = /^\s*(主题|资料范围|数据来源|统计口径|统计区间|统计对象|统计时间|截至(?:日期|时间)|发布日期|更新(?:日期|时间)|市场|币种|单位)[：:]\s*(\S.*)$/;
function extractEditorialFacts(blocks: PageBlock[], pattern: RegExp) {
  const facts: EditorialFact[] = [];
  let consumed = 0;
  const rest: PageBlock[] = [];
  for (const block of blocks) {
    if (block.type !== "paragraph" || splitCheckPhoneBilingualDisplay(block.text)) break;
    const lines = block.text.split("\n");
    let skipped = 0;
    for (const line of lines) {
      const field = line.match(pattern);
      if (!field) break;
      facts.push({label:field[1],value:field[2]});
      skipped++;
    }
    if (!skipped) break;
    consumed++;
    if (skipped < lines.length) {
      rest.push({type:"paragraph",text:lines.slice(skipped).join("\n")});
      break;
    }
  }
  return { facts, rest:[...rest,...blocks.slice(consumed)] };
}

// Normalize the opening title/genre facts to one pair of columns. An explicit
// film title wins over the heading fallback; repeated aliases collapse while
// genuinely different saved values survive instead of being guessed away.
function orderMovieFacts(facts: EditorialFact[], fallbackTitle?: string): EditorialFact[] {
  const titles = [...new Set(facts.filter(f=>movieTitleFields.has(f.label)).map(f=>f.value.trim()))];
  const genres = [...new Set(facts.filter(f=>movieGenreFields.has(f.label)).map(f=>f.value.trim()))];
  return [
    ...(titles.length || fallbackTitle ? [{label:"片名",value:titles.length ? titles.join(" / ") : fallbackTitle!}] : []),
    ...(genres.length ? [{label:"类型",value:genres.join(" / ")}] : []),
    ...facts.filter(f=>!movieTitleFields.has(f.label) && !movieGenreFields.has(f.label)),
  ];
}

function EditorialFacts({ facts, kind }: {facts: EditorialFact[];kind: "movie" | "food" | "health"}) {
  if (!facts.length) return null;
  return <dl className={kind+"-facts"} aria-label={kind==="movie" ? "影片资料" : kind==="health" ? "健康资料" : "实用信息"}>
    {facts.map(({label,value},i)=><div key={i}><dt>{label}</dt><dd><CheckPhoneBilingualText text={value} tone="browser"/></dd></div>)}
  </dl>;
}

function EditorialBody({ theme, blocks }: { theme: "food" | "film"; blocks: PageBlock[] }) {
  const groups = groupEditorialBlocks(blocks);
  const text = (value: string) => <CheckPhoneBilingualText text={value} tone="browser"/>;
  return <div className="editorial-body">
    {groups.map((group,index)=>{
      const listKind = theme === "food" && group.heading
        ? /^(?:(?:制作|烹饪)?(?:步骤|做法)|怎么做|做法步骤)$/.test(group.heading.trim()) ? "steps"
          : /食材|用料|材料清单|点菜|从这些菜|菜单|推荐菜/.test(group.heading) ? "menu" : ""
        : "";
      return <div key={index} className={group.heading ? "editorial-chapter" : "editorial-opening"}>
        {group.heading && <h2>{text(group.heading)}</h2>}
        {group.blocks.map((block,i)=>{
          if (block.type === "list") {
            if (listKind==="steps") return <ol className="food-steps" key={i}>{block.items.map((v,j)=><li key={j}>{text(v)}</li>)}</ol>;
            return <ul className={listKind==="menu" ? "food-menu" : undefined} key={i}>
              {block.items.map((v,j)=>{
                const row = listKind==="menu" && !splitCheckPhoneBilingualDisplay(v) && v.match(/^([^：:]{1,16})[：:]\s*(.+)$/);
                return <li key={j}>{row ? <><strong>{text(row[1])}</strong><span>{text(row[2])}</span></> : text(v)}</li>;
              })}
            </ul>;
          }
          return <p key={i}>{text(block.text)}</p>;
        })}
      </div>;
    })}
  </div>;
}

type EditorialCoverAsset = { src: string; alt: string; credit: string; source: string };

const foodEditorialCovers = [
  { src: "/checkphone-reader-food-bread.webp", alt: "木板上的面包和番茄小食", credit: "Beyza Yalçın", source: "https://www.pexels.com/photo/rustic-bread-and-vegetables-on-a-wooden-table-30876251/" },
  { src: "/checkphone-reader-food-breakfast.webp", alt: "深色木桌上的煎蛋吐司和咖啡", credit: "Daniela Constantini", source: "https://www.pexels.com/photo/served-delicious-breakfast-on-wooden-table-5591699/" },
] as const satisfies readonly EditorialCoverAsset[];

const filmEditorialCover: EditorialCoverAsset = {
  src: "/checkphone-reader-film-projector.webp", alt: "老式电影放映机和左侧铜色胶盘", credit: "Declan Sun", source: "https://unsplash.com/photos/a-vintage-film-projector-with-a-large-film-reel-sN_joP-Y4kI",
};

function getFoodEditorialCover(item: SafariPageItem): EditorialCoverAsset {
  // Use each saved record as the seed so rerendering or reopening never changes its cover.
  const key = item.id || `${item.urlLabel}\n${item.title}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return foodEditorialCovers[(hash >>> 16) % foodEditorialCovers.length]!;
}

function EditorialCover({ kind, cover }: { kind: "food" | "film"; cover: EditorialCoverAsset }) {
  return <figure className={`editorial-cover editorial-cover--${kind}`}>
    <img src={cover.src} alt={cover.alt} width={960} height={508} decoding="async" />
    <figcaption><a href={cover.source} target="_blank" rel="noreferrer">栏目配图 · {cover.credit}</a></figcaption>
  </figure>;
}

function FoodMasthead({ name, section, heading, facts, cover }: { name: string; section: string; heading: ReactNode; facts: EditorialFact[]; cover: EditorialCoverAsset }) {
  return <header className="food-masthead">
    {name && <div className="food-brand">{name}</div>}
    <EditorialCover kind="food" cover={cover}/>
    <div className="food-lead"><div className="meta">{section}</div>{heading}<EditorialFacts facts={facts} kind="food"/></div>
  </header>;
}

function FinanceMasthead({ name, category, heading }: { name: string; category: string; heading: ReactNode }) {
  return <>
    <header className="finance-masthead" aria-hidden={!name || undefined}>
      <span className="finance-emblem" aria-hidden="true">
        <svg width={13} height={14} viewBox="0 0 13 14" fill="none" stroke="currentColor" strokeWidth={1.5}>
          <path d="M2 11V7M6.5 11V4M11 11V1" />
        </svg>
      </span>
      {name && <span>{name}</span>}
    </header>
    <div className="finance-hero">
      <div className="finance-lead">
        {category && <div className="finance-category">{category}</div>}
        {heading}
      </div>
    </div>
  </>;
}

function SafariWebpage({ item, site }: { item: SafariPageItem; site: Identity }) {
  const title = readReaderTitle(item, site);
  const { theme } = site;
  // Film intentionally has no visible masthead/H1. Do not remove source rows on
  // the assumption that a heading already displayed their information.
  const body = theme === "film" ? normalizeBilingualTextInput(item.content || "").trim() : readerBody(item,title);
  if (Object.prototype.hasOwnProperty.call(extensions,theme) || theme==="neutral" || theme==="social") {
    return <ReaderFeature key={item.id} item={item} site={site} title={title} body={body}/>;
  }
  const masthead = title.masthead;
  const { icon: Icon, section, color } = sites[theme];
  const scene = scenes[theme];
  const figure = theme === "map" || theme === "travel";
  const blocks = body ? browserPageBlocks(body) : [];
  const checks = theme === "guide" ? [...new Set(body?.match(/冷车胎压|防冻液(?:冰点)?|(?:雨刮)?玻璃水|蓄电池|刹车片|机油|轮胎|制动液|空调滤芯/g) || [])] : [];
  const parts = title.title.match(/^(.{2,24}[一-鿿])\s+([一-鿿].{3,})$/);
  const health = theme === "health";
  const mapHeading = theme === "map" ? getCheckPhoneMapHeadline(title.title) : undefined;
  if (mapHeading && title.title !== readBrowserText(item.title).title) mapHeading.section = "地点详情";
  const question = health && /[?？]|[吗呢么]$|能否|是否|怎么办|如何|为什么|怎么/.test(title.title);
  const healthEditorial = health ? extractEditorialFacts(blocks,healthField) : {facts:[],rest:blocks};
  const heading = <><h1>{parts && (theme==="guide" || theme==="military")
    ? <>{parts[1]}{theme==="military" && <br/>}<span>{parts[2]}</span></> : mapHeading?.title ?? title.title}</h1>
    {mapHeading?.subtitle && <p className="cp-place-subtitle">{mapHeading.subtitle}</p>}
    {title.translation && <p>{title.translation}</p>}</>;
  const isFilm = theme === "film";
  const isFood = theme === "food";
  const isFinance = theme === "finance";
  const savedFinanceCategory = isFinance && "categoryLabel" in item ? item.categoryLabel?.trim() || "" : "";
  const financeCategory = savedFinanceCategory && !/^(?:收藏|资料|其他|未分类)$/.test(savedFinanceCategory) ? savedFinanceCategory : section;
  const recipe = isFood && blocks.some(block=>block.type==="heading" && /^(?:食材|用料|材料(?:清单)?)$/.test(block.text.trim())) &&
    blocks.some(block=>block.type==="heading" && /做法|步骤/.test(block.text));
  const editorial = isFilm || isFood ? extractEditorialFacts(blocks,isFilm ? movieField : recipe ? recipeField : restaurantField) : {facts:[],rest:blocks};
  const filmTitle = isFilm ? title.title.match(/^《([^》]+)》/)?.[1] : undefined;
  const movieFacts = isFilm ? orderMovieFacts(editorial.facts,filmTitle) : [];
  const firstReviewParagraph=editorial.rest[0];
  const reviewLead=isFilm && editorial.rest.length>1 && firstReviewParagraph?.type==="paragraph" &&
    !firstReviewParagraph.text.includes("\n") && !splitCheckPhoneBilingualDisplay(firstReviewParagraph.text) &&
    /^[^：:\n]{15,145}$/.test(firstReviewParagraph.text) ? firstReviewParagraph.text : "";
  const editorialBody=reviewLead ? editorial.rest.slice(1) : editorial.rest;
  const picture = scene && <div className="illustration" aria-hidden="true" dangerouslySetInnerHTML={{__html:scene}}/>;
  const text = (value:string) => <CheckPhoneBilingualText text={value} tone="browser" />;
  const score = theme==="sports" && !splitCheckPhoneBilingualDisplay(body || "") && blocks[0]?.type==="paragraph"
    ? blocks[0].text.match(/^([^\n]{1,18}?)\s+(\d{1,3}\s*[:：]\s*\d{1,3})\s+([^\n]{1,18})$/) : null;
  const quarters = score ? blocks.flatMap(block => block.type==="paragraph"
    ? block.text.split("\n").map(row=>row.match(/^节次\s+(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)$/)).filter((row):row is RegExpMatchArray=>!!row) : []) : [];
  const scores = score ? score[2].split(/[:：]/).map(Number) : [];
  const showTable = score && quarters.length===2 && quarters.every((row,i)=>row[1]===score[i===0?1:3].trim() && row.slice(2).reduce((sum,v)=>sum+Number(v),0)===scores[i]);
  return <div className="tutuma-reader" style={{"--c":color} as CSSProperties}>
    <div className={layouts[theme] || "plain"} data-format={isFood ? recipe ? "recipe" : "dining" : undefined}>
      {isFinance ? <FinanceMasthead name={masthead} category={financeCategory} heading={heading} /> : isFilm ? <EditorialCover kind="film" cover={filmEditorialCover}/> : figure ? <figure>{picture}{masthead && <b>{masthead}</b>}{theme==="map" && <small>示意图</small>}</figure> : <>
        {theme==="food" ? <FoodMasthead name={masthead} section={recipe ? "食谱" : section} heading={heading} facts={editorial.facts} cover={getFoodEditorialCover(item)} /> : masthead && <header><span>
          {!["military","editorial","commerce"].includes(theme) && <Icon size={theme==="sports"?17:22}/>}
          {masthead}</span>
          {["technology","education"].includes(theme) && <small>{section}</small>}
        </header>}
        {theme==="military" && <div className="path">资料首页　 /　 军事资料</div>}
        {theme!=="education" && picture}

      </>}
      {score && <div className="line">{score[1]}<b>{score[2]}</b>{score[3]}</div>}
      {health && <div className="q">{question?"读者提问":"健康科普"}{heading}</div>}
      <section aria-label={isFilm ? title.title : undefined} className={isFinance ? "finance-body" : undefined}>
        {isFilm && <><EditorialFacts kind="movie" facts={movieFacts}/>{reviewLead && <p className="movie-lede">{text(reviewLead)}</p>}</>}
        {!health && !isFilm && !isFood && !isFinance && <>
          {!(["military","guide"] as string[]).includes(theme) && <div className="meta">{mapHeading?.section ?? section}</div>}
          {heading}
        </>}
        {question && blocks.length>0 && <div className="answer">健康解答</div>}
        {health && <EditorialFacts kind="health" facts={healthEditorial.facts}/>}
        {checks.length>=2 && <div className="checks" key={item.id}><strong>检查清单</strong>{checks.map(c=><label key={c}><input type="checkbox"/>{c}</label>)}</div>}
        {theme==="education" && picture}
        {showTable && <dl>{["节次","一","二","三","四",...quarters.flatMap(row=>row.slice(1))].map((v,i)=>i%5?<dd key={i}>{v}</dd>:<dt key={i}>{v}</dt>)}</dl>}
        {!blocks.length && !item.content?.trim() && <p>这条记录没有保存网页正文。</p>}
        {theme==="food" || isFilm ? <EditorialBody theme={theme==="food"?"food":"film"} blocks={editorialBody}/> : healthEditorial.rest.map((block,i)=>{
          if (score && i===0) return null;
          if (block.type==="heading") return <h2 key={i}>{text(block.text)}</h2>;
          if (block.type==="list") return <ul key={i}>{block.items.map((v,j)=><li key={j}>{text(v)}</li>)}</ul>;
          if (showTable && quarters.some(row=>block.text.split("\n").includes(row[0]))) {
            const rest=block.text.split("\n").filter(line=>!quarters.some(row=>row[0]===line)).join("\n");
            return rest ? <p key={i}>{text(rest)}</p> : null;
          }
          const trend=isFinance && block.text.match(/^趋势\s+(\S+)\s+(\S+)\s+(\d+(?:\.\d+)?(?: +\d+(?:\.\d+)?){1,11})$/);
          if (trend) {
            const values=trend[3].split(/ +/).map(Number);
            const max=Math.max(1,...values);
            if (Number.isFinite(max)) return <figure className="finance-trend" key={i}><b>{trend[1]}</b>　<small>{trend[2]}</small>
              <svg className="scene" viewBox="0 0 393 146" role="img" aria-label={trend[3]}>
                {values.map((v,j)=>{
                  const step=393/values.length, h=v/max*102;
                  return <g key={j}><rect x={step*(j+.19)} y={118-h} width={step*.62} height={h} fill={j>=values.length-2?"#c4653e":"#254661"}/>
                    <text x={step*(j+.5)} y="137" textAnchor="middle" fontSize="12">{v}</text></g>;
                })}
              </svg></figure>;
          }
          if (isFinance) {
            const { facts, rest } = extractEditorialFacts([block], financeField);
            if (facts.length) return <div key={i}>
              <dl className="finance-details">
                {facts.map((fact, j) => <div key={j}><dt>{fact.label}：</dt><dd>{text(fact.value)}</dd></div>)}
              </dl>
              {rest.map((entry, j) => entry.type === "paragraph" && <p key={j}>{text(entry.text)}</p>)}
            </div>;
          }
          if (theme==="law" && /^争议焦点/.test(block.text)) return <aside key={i}>{text(block.text)}</aside>;
          if (theme==="commerce" && /^[¥￥$₩€]/.test(block.text)) return <strong key={i}>{text(block.text)}</strong>;
          if (theme==="map" && !splitCheckPhoneBilingualDisplay(block.text)) {
            const icons = { address: MapPin, hours: Clock, entrance: DoorOpen, parking: SquareParking, route: Navigation2 };
            const entries = splitCheckPhoneMapParagraph(block.text);
            // Keep ordinary description as prose; only confirmed fields get marked rows.
            if (!entries.some(entry => entry.type === "detail")) return <p key={i}>{text(block.text)}</p>;
            return <div className="cp-place-details" key={i}>{entries.map((entry, j) => {
              if (entry.type === "text") return <p key={j}>{text(entry.text)}</p>;
              const RowIcon = icons[entry.kind];
              return <dl key={j} className="cp-place-detail">
                <dt><RowIcon size={16} aria-hidden />{entry.label}</dt>
                <dd>{text(entry.text)}</dd>
              </dl>;
            })}</div>;
          }
          return <p key={i}>{text(block.text)}</p>;
        })}
      </section>
    </div>
  </div>;
}

export function CheckPhoneBrowserPage({ character, onBack }: CheckPhoneBrowserPageProps) {
  const [snapshot, setSnapshot] = useState<CheckPhoneSnapshot<CheckPhoneBrowserPayload> | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useCheckPhoneRefresh(character.id, "browser", setSnapshot);
  const [error, setError] = useState<string | null>(null);
  const [debugRawOutput, setDebugRawOutput] = useState<string | null>(null);
  const [debugSanitizedOutput, setDebugSanitizedOutput] = useState<string | null>(null);
  const [debugParseMode, setDebugParseMode] = useState<"raw" | "sanitized" | "failed" | null>(null);
  const [debugParseError, setDebugParseError] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const historyTools = usePhoneHistory(snapshot, setSnapshot, loading);
  const offsets = useRef({ history: 0, bookmarks: 0 });
  const [activeTab, setActiveTab] = useState<BrowserTab>("history");
  const [searchText, setSearchText] = useState("");
  const [selectedItem, setSelectedItem] = useState<CheckPhoneBrowserPayload["history"][number] | CheckPhoneBrowserPayload["bookmarks"][number] | null>(null);
  const [forwardItem, setForwardItem] = useState<CheckPhoneBrowserPayload["history"][number] | CheckPhoneBrowserPayload["bookmarks"][number] | null>(null);

  useEffect(() => {
    let cancelled = false;
    offsets.current = { history: 0, bookmarks: 0 };
    setLoaded(false);
    setError(null);
    setSnapshot(null);
    setSelectedItem(null);
    setForwardItem(null);
    setSearchText("");
    setDebugRawOutput(null);
    setDebugSanitizedOutput(null);
    setDebugParseMode(null);
    setDebugParseError(null);
    (async () => {
      const cached = await loadPhoneSnapshot<CheckPhoneBrowserPayload>(character.id, "browser");
      if (cancelled) return;
      setSnapshot(cached);
      setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [character.id]);

  async function handleRefresh() {
    if (loading) return;
    if (!setLoading(true)) return;
    setError(null);
    setDebugRawOutput(null);
    setDebugSanitizedOutput(null);
    setDebugParseMode(null);
    setDebugParseError(null);
    const result = await generateCheckPhoneBrowser(character.id, snapshot?.payload ?? null, snapshot?.updatedAt);
    if (result.payload) {
      const now = new Date().toISOString();
      const nextSnapshot: CheckPhoneSnapshot<CheckPhoneBrowserPayload> = {
        id: `${character.id}:browser`, characterId: character.id, appId: "browser",
        generatedAt: snapshot?.generatedAt ?? now, updatedAt: now, summary: result.summary, payload: result.payload,
      };
      await savePhoneSnapshot(nextSnapshot);
      setSnapshot(nextSnapshot);
    }
    setError(result.error ?? null);
    setDebugRawOutput(result.debugRawOutput ?? null);
    setDebugSanitizedOutput(result.debugSanitizedOutput ?? null);
    setDebugParseMode(result.debugParseMode ?? null);
    setDebugParseError(result.debugParseError ?? null);
    setLoading(false);
    setLoaded(true);
  }

  async function handleClear() {
    if (loading) return;
    await clearPhoneSnapshot(character.id, "browser");
    setSnapshot(null);
    setSelectedItem(null);
    setForwardItem(null);
    setError(null);
    setDebugRawOutput(null);
    setDebugSanitizedOutput(null);
    setDebugParseMode(null);
    setDebugParseError(null);
    setLoaded(true);
    setConfirmClearOpen(false);
  }

  const payload = snapshot?.payload ?? null;
  const siteIndex = useMemo(() => indexSites([...(payload?.history ?? []), ...(payload?.bookmarks ?? [])]), [payload]);
  const siteOf = (item: SafariPageItem) => siteIndex.get(item) ?? identifySite(item);
  const dateOf = (item: CheckPhoneBrowserPayload["history"][number]) =>
    checkPhoneRecordDate(checkPhoneHistoricalDisplayDay(item,item.createdAt) || item.createdAt, snapshot?.updatedAt || snapshot?.generatedAt);
  const history = sortCheckPhoneRecords(payload?.history ?? [], item => dateOf(item).order);
  const bookmarks = payload?.bookmarks ?? [];
  const query = searchText.trim().toLocaleLowerCase();
  const visibleHistory = history.filter((item) => !query || `${item.title} ${readReaderTitle(item, siteOf(item)).title} ${displayBrowserAddress(item, siteOf(item))}`.toLocaleLowerCase().includes(query));
  const visibleBookmarks = bookmarks.filter((item) => !query || `${item.title} ${readReaderTitle(item, siteOf(item)).title} ${displayBrowserAddress(item, siteOf(item))} ${item.categoryLabel}`.toLocaleLowerCase().includes(query));
  const visibleItems = activeTab === "history" ? visibleHistory : visibleBookmarks;
  const restoreList = useCallback((node: HTMLDivElement | null) => {
    if (node && !selectedItem) node.scrollTop = offsets.current[activeTab];
  }, [activeTab, selectedItem]);
  const articleTitle = selectedItem ? readReaderTitle(selectedItem, siteOf(selectedItem)) : null;
  const ordinary = (
    <div className={`cp-browser-module cp-safari-module${selectedItem ? " is-reading" : ""}`}>
      <div key={selectedItem ? `detail:${selectedItem.id}` : "list"} className="cp-safari-content" ref={restoreList}
        onScroll={selectedItem ? undefined : event => { offsets.current[activeTab] = event.currentTarget.scrollTop; }}>
        {selectedItem ? (
          <SafariWebpage site={siteOf(selectedItem)} item={selectedItem} />
        ) : <>
        <div className="cp-safari-heading">
          <div>
            <h1>{activeTab === "history" ? "历史记录" : "个人收藏"}</h1>
          </div>
          <div className="cp-safari-heading-actions">
            <button type="button" className="cp-safari-icon-button" onClick={handleRefresh} disabled={loading} aria-label="刷新浏览记录">
              <RefreshCw size={18} className={loading ? "cp-spin" : ""} />
            </button>
            <button type="button" className="cp-safari-icon-button cp-safari-clear" onClick={() => setConfirmClearOpen(true)} disabled={loading || !snapshot} aria-label="清空浏览记录">
              <Trash2 size={17} />
            </button>
          </div>
        </div>

        <div className="cp-safari-segmented" role="tablist" aria-label="浏览器内容">
          <button type="button" role="tab" aria-selected={activeTab === "history"} className={activeTab === "history" ? "active" : ""} onClick={() => setActiveTab("history")}>
            <Clock size={14} /> 历史记录
          </button>
          <button type="button" role="tab" aria-selected={activeTab === "bookmarks"} className={activeTab === "bookmarks" ? "active" : ""} onClick={() => setActiveTab("bookmarks")}>
            <Bookmark size={14} /> 收藏夹
          </button>
        </div>

        <div className="cp-safari-search">
          <Search size={16} aria-hidden="true" />
          <input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder={activeTab === "history" ? "搜索历史记录" : "搜索收藏夹"} aria-label="搜索网页标题和网址" />
          {searchText ? <button type="button" onClick={() => setSearchText("")} aria-label="清除搜索"><X size={15} /></button> : null}
        </div>

        {loading && <div className="cp-safari-loading" aria-live="polite"><RefreshCw size={14} className="cp-spin" /> 正在同步浏览记录…</div>}
        {!loaded && <div className="cp-safari-state">正在打开浏览器…</div>}
        {loaded && !payload && !loading && !error && (
          <div className="cp-safari-empty"><Globe size={28} /><strong>暂无浏览记录</strong><span>刷新后同步角色手机中的历史记录与收藏</span></div>
        )}
        {error && <CheckPhoneDebugErrorCard title="暂时无法解析浏览器内容。" error={error} debugParseMode={debugParseMode} debugParseError={debugParseError} debugRawOutput={debugRawOutput} debugSanitizedOutput={debugSanitizedOutput} />}

        {loaded && payload && (
          <section className="cp-safari-list-section" aria-label={activeTab === "history" ? "历史记录列表" : "收藏夹列表"}>
            <div className="cp-safari-list-caption">{query ? `找到 ${visibleItems.length} 条结果` : activeTab === "history" ? `${history.length} 条浏览记录` : `${bookmarks.length} 个收藏网页`}</div>
            {!visibleItems.length && <div className="cp-safari-empty-list">{query ? "没有找到相关网页" : activeTab === "history" ? "暂无历史记录" : "暂无收藏网页"}</div>}
            <div className="cp-safari-rows">
            {activeTab === "history" && visibleHistory.map((item) => {
              return (
                historyTools.row("history", item, <article key={item.id} data-list-item={item.id} className="cp-safari-row">
                  <button type="button" className="cp-safari-row-main" onClick={() => { setSelectedItem(item); setForwardItem(null); }}>
                    <SiteIcon theme={siteOf(item).theme} />
                    <span className="cp-safari-row-copy">
                      <span className="cp-safari-row-title truncate">{readReaderTitle(item, siteOf(item)).title}</span>
                      <span className="cp-safari-row-url">{displayBrowserAddress(item, siteOf(item))}</span>
                      {item.content?.trim() ? <span className="cp-safari-row-snippet">{readBrowserText(item.content).title}</span> : null}
                      <time className="cp-safari-row-time">{dateOf(item).label}</time>
                    </span>
                    <span className="cp-safari-row-meta" aria-hidden="true"><ChevronRight size={16} /></span>
                  </button>
                </article>)
              );
            })}
            {activeTab === "bookmarks" && visibleBookmarks.map((item) => {
              return (
                historyTools.row("bookmarks", item, <article key={item.id} data-list-item={item.id} className="cp-safari-row cp-safari-bookmark-row">
                  <button type="button" className="cp-safari-row-main" onClick={() => { setSelectedItem(item); setForwardItem(null); }}>
                    <SiteIcon theme={siteOf(item).theme} />
                    <span className="cp-safari-row-copy">
                      <span className="cp-safari-row-title truncate">{readReaderTitle(item, siteOf(item)).title}</span>
                      <span className="cp-safari-row-url">{displayBrowserAddress(item, siteOf(item))}</span>
                      {item.content?.trim() && item.content.trim()!==item.title.trim() && <span className="cp-safari-row-snippet">{readBrowserText(item.content).title.replace(/^(?:#{2,6}|[-•])\s+/gm,"").replace(/\s+/g," ")}</span>}
                    </span>
                    <span className="cp-safari-row-meta" aria-hidden="true"><ChevronRight size={16} /></span>
                  </button>
                </article>)
              );
            })}
            </div>
          </section>
        )}
        </>}
      </div>
      {historyTools.panel}
      {confirmClearOpen && <ConfirmDialog title="清空浏览器内容？" message="确认后会清空当前浏览器缓存。之后重新刷新时，不会再带入旧浏览内容。" variant="danger" confirmLabel="确认清空" cancelLabel="取消" onConfirm={handleClear} onCancel={() => setConfirmClearOpen(false)} />}
    </div>
  );
  return (
    <BrowserApp
      owner={character.id}
      onClose={onBack}
      ordinary={ordinary}
      ordinaryToolbar={{
        address: selectedItem ? displayBrowserAddress(selectedItem, siteOf(selectedItem)) : undefined,
        reading: !!selectedItem,
        theme: selectedItem ? siteOf(selectedItem).theme : undefined,
        notes: selectedItem ? getReaderNotes(selectedItem) : undefined,
        onBack: selectedItem ? () => { setForwardItem(selectedItem); setSelectedItem(null); } : onBack,
        onForward: !selectedItem && forwardItem && [...history, ...bookmarks].includes(forwardItem) ? () => { setSelectedItem(forwardItem); setForwardItem(null); } : undefined,
        share: selectedItem && articleTitle ? { title: articleTitle.title, text: selectedItem.urlLabel === "未记录网址" || !selectedItem.urlLabel ? articleTitle.title : selectedItem.urlLabel } : undefined,
        onRefresh: handleRefresh,
        refreshDisabled: loading,
        onBookmarks: () => { setSelectedItem(null); setForwardItem(null); setActiveTab("bookmarks"); },
      }}
    />
  );
}
