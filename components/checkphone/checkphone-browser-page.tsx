"use client";

import { BrowserApp } from "@/components/browser/browser-app";
import { type CSSProperties, useEffect, useMemo, useRef, useCallback, useState } from "react";
import { useCheckPhoneRefresh } from "@/lib/checkphone-refresh-tracker";
import { MapPin, Film, Shield, HeartPulse, Utensils, Scale, TrendingUp, GraduationCap, Trophy, MessageCircle, ShoppingBag, Mountain, Box, Newspaper, Bookmark, Clock, Globe, RefreshCw, Trash2, Search, ChevronRight, X } from "lucide-react";
import { CheckPhoneBilingualText } from "@/components/checkphone/checkphone-bilingual-text";
import { CheckPhoneDebugErrorCard } from "@/components/checkphone/checkphone-debug-error-card";
import { normalizeBilingualTextInput, splitBilingualText } from "@/lib/bilingual-text";
import { ConfirmDialog } from "@/components/ui";
import type { Character } from "@/lib/character-types";
import type { CheckPhoneBrowserPayload, CheckPhoneSnapshot } from "@/lib/checkphone-config";
import { generateCheckPhoneBrowser } from "@/lib/checkphone-engine";
import { clearPhoneSnapshot, loadPhoneSnapshot, savePhoneSnapshot } from "@/lib/checkphone-storage";

type CheckPhoneBrowserPageProps = { character: Character; onBack: () => void };

type BrowserTab = "history" | "bookmarks";

function SpeedMark({ size = 24 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M1 17 8 7h3L4 17zm5 0 7-10h4l-7 10zm6 0 7-10h5l-7 10z"/>
  </svg>;
}

const sites = {
  map: { name: "城市地图", section: "地点与路线", layout: "compact", icon: MapPin, color: "#147e78", match: /\b(?:maps?|amap|parking|directions|navigation|place)\b|地图|导航|停车场|停车入口|路线规划|导航位置|停车指引/i },
  film: { name: "银幕志", section: "影视评论", layout: "center", icon: Film, color: "#191919", match: /\b(?:movies?|cinema|films?|imdb|tv)\b|电影|影评|剧评|剧情解析|恐怖片|电视剧|影视/i },
  military: { name: "国防资料库", section: "军事资料", layout: "compact", icon: Shield, color: "#50604b", match: /\b(?:mil|military|defense|army)\b|军事|军队|国防|军训|部队|作战训练/i },
  health: { name: "健康读本", section: "健康科普", layout: "compact", icon: HeartPulse, color: "#11827e", match: /\b(?:health|medical|hospital|clinic|medicine)\b|医疗|健康|经期|月经|宫寒|医院|症状|医学|疾病|诊疗/i },
  food: { name: "食味", section: "美食餐饮", layout: "paper", icon: Utensils, color: "#c95618", match: /\b(?:food|recipe|recipes|dining|restaurant)\b|餐厅|美食|火锅|菜谱|餐饮|餐馆|饮食/i },
  law: { name: "法典", section: "法律资料", layout: "compact", icon: Scale, color: "#364d70", match: /\b(?:law|legal|court)\b|法律|法规|法院|民法典|律师|诉讼/i },
  finance: { name: "财经观察", section: "金融市场", layout: "compact", icon: TrendingUp, color: "#235b51", match: /\b(?:finance|stocks?|bank|funds?|invest)\b|财经|金融|股票|基金|银行|理财|证券|汇率/i },
  education: { name: "学堂", section: "学习资料", layout: "paper", icon: GraduationCap, color: "#745433", match: /\b(?:edu|education|school|course|study)\b|教育|学习资料|学校|大学|课程|高考|考研|教材/i },
  sports: { name: "赛场", section: "体育赛事", layout: "compact", icon: Trophy, color: "#257145", match: /\b(?:sports?|nba|football|soccer)\b|体育|运动会|联赛|篮球|足球|赛事|网球/i },
  guide: { name: "Auto Guide", section: "用车指南", layout: "compact", icon: SpeedMark, color: "#202124", match: /\b(?:autos?|cars?|vehicle|automotive|audi)\b|汽车|防冻液|胎压|车主|车型|用车|冬季保养/i },
  social: { name: "社区广场", section: "社区", layout: "center", icon: MessageCircle, color: "#62577a", match: /\b(?:youtube|bilibili|tiktok|instagram|weibo|reddit|forum|community|social|video)\b|论坛|社交|视频|帖子|社区/i },
  commerce: { name: "好物集", section: "购物指南", layout: "paper", icon: ShoppingBag, color: "#885235", match: /\b(?:shopping|shop|store|mall|market|amazon|taobao|tmall|jd)\b|淘宝|天猫|京东|购物|旗舰店|商品|优惠/i },
  travel: { name: "远行", section: "旅行指南", layout: "center", icon: Mountain, color: "#36655b", match: /\b(?:travel|trip|hotel|flight|booking)\b|旅游|旅行|出游|景区|酒店|机票|景点|民宿/i },
  technology: { name: "Tech Notes", section: "技术资料", layout: "compact", icon: Box, color: "#465589", match: /\b(?:github|developer|docs|software|technology|tech)\b|科技|数码|软件|代码|编程|开发文档|技术资料/i },
  editorial: { name: "每日观察", section: "资讯", layout: "paper", icon: Newspaper, color: "#835534", match: /\b(?:news|journal|times|daily|report)\b|报刊|新闻|资讯|报道|专栏|时政/i },
  neutral: { name: "网页", section: "", layout: "compact", icon: Globe, color: "#525769", match: null },
} as const;

type SafariTheme = keyof typeof sites;
const themes = Object.keys(sites) as SafariTheme[];

function readBrowserText(value: string) {
  const normalized = normalizeBilingualTextInput(value);
  const split = splitBilingualText(normalized);
  return { title: split?.original ?? normalized, translation: split?.translated };
}

function classifySiteLabel(label: string) {
  return themes.find(key => sites[key].match?.test(label));
}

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
  const candidate = readBrowserText(item.siteTitle || "").title.trim();
  const name = /https?:|www\.|[a-z0-9-]+\.[a-z]{2,}\b|^未记录网址$/i.test(candidate)
    || candidate === readBrowserText(item.title).title ? "" : candidate;
  const signals = [host, name, "categoryLabel" in item ? item.categoryLabel : "", item.title, path, item.content?.slice(0, 300)];
  for (const [rank, label] of signals.entries()) {
    const theme = label ? classifySiteLabel(label) : undefined;
    if (theme) return { host, name, theme, rank };
  }
  return { host, name, theme: "neutral" as const, rank: signals.length };
}

type Identity = ReturnType<typeof identifySite>;

function indexSites(items: SafariPageItem[]) {
  const hosts = new Map<string, Identity>();
  const records = new Map<SafariPageItem, Identity>();
  for (const item of items) {
    const site = identifySite(item);
    // Bare placeholder domains cannot identify a shared site.
    const key = /^example\.(com|org|net)$/.test(site.host) ? "" : site.host;
    const shared = key && hosts.get(key);
    if (shared) {
      if (!shared.name) shared.name = site.name;
      if (site.rank < shared.rank) {
        shared.theme = site.theme;
        shared.rank = site.rank;
      }
      records.set(item, shared);
    } else {
      if (key) hosts.set(key, site);
      records.set(item, site);
    }
  }
  return records;
}

function SiteIcon({ theme }: { theme: SafariTheme }) {
  const { icon: Icon, color } = sites[theme];
  return <span className="cp-safari-favicon" style={{ color, backgroundColor: color + "10" }}><Icon size={18} aria-hidden /></span>;
}

function SiteBanner({ theme, name }: { theme: SafariTheme; name: string }) {
  const { icon: Icon, section, color } = sites[theme];
  if (theme === "map") return (
    <header className="cp-place-map">
      <svg viewBox="0 0 390 198" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <rect width="390" height="198" fill="#eeece6"/>
        <path fill="#d6e5c8" d="M31 80l55-20 12 34-56 19zM304 131l34-15 24 48-36 18zM205 0h62l-18 28-46-7z"/>
        <path stroke="#acd6e9" strokeWidth="30" fill="none" d="M105 220C130 105 287 153 294 69Q298 24 350-18"/>
        <g fill="none" stroke="#fff">
          <path strokeWidth="5" d="M-8 72L209 0M0 145L252 57L390 96M42 198L21 120L0 80M38 0L111 205M109 0L177 198M172 0L249 210M241 0L202 109M311 0L390 48M302 198L353 0M215 185L393 118M0 182L230 100"/>
          <path strokeWidth="9" d="M0 102L247 22L400 66M68 0L144 212M254 0L274 205M0 160L390 174"/>
        </g>
        <path fill="#fff" opacity=".55" d="M0 0h165l-19 50H0z"/>
        <MapPin x="178" y="73" width="34" height="34" fill={color} color="white" strokeWidth="1.3"/>
      </svg>
      <strong>{name}</strong><small>示意图</small>
    </header>
  );
  if (theme === "military") return <header className="cp-archive">
    <div><strong>{name}</strong><small>ARCHIVE</small></div>
    <div>资料首页　 /　 {section}</div>
  </header>;
  if (theme === "guide") return <header className="cp-motor">
    <div><strong><Icon size={27} aria-hidden/>{name}</strong><small>{section}</small></div>
    <svg aria-hidden="true" viewBox="0 0 360 108" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round">
      <path opacity=".26" d="M12 86H348M79 10V99M276 10V99M28 25H331M22 82V30m-4 4 4-4 4 4m-8 44 4 4 4-4"/>
      <path d="M57 73 37 70 35 59 40 54 40 40 76 38Q103 25 133 20Q169 15 199 23L241 41Q295 45 315 54L323 71 318 75H298M101 76H254M40 54 60 55M103 67 250 64M290 51 310 59H298L290 51ZM91 40Q140 14 196 27L224 41ZM151 24 147 40 151 64M199 43 212 43M110 43H122M219 42 223 63M57 74a22 22 0 0 1 44 0M254 74a22 22 0 0 1 44 0"/>
      {[79,276].map(x=><g key={x}><circle cx={x} cy="69" r="17"/><circle cx={x} cy="69" r="10"/><path stroke="white" d={`M${x-5} 69h10m-5-5v10`}/></g>)}
    </svg>
  </header>;
  if (theme === "health") return <header className="cp-well">
    <strong><Icon size={21} aria-hidden/>{name}</strong>
    <small>{section}</small>
  </header>;
  if (theme === "film") return <header className="cp-reader-brand"><Icon size={22} aria-hidden/><strong>{name}</strong><small>CINEMA</small></header>;
  return (
    <header className="cp-publication">
      <div className="cp-wordmark"><Icon size={24} aria-hidden/><strong>{name}</strong></div>
      {theme === "travel" && <svg className="cp-ridges" viewBox="0 0 390 118" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 98 64 85 103 93 147 68 174 79 245 27 289 56 327 35 390 73V118H0Z" fill="#bad6c9"/>
        <path d="M0 107 68 96 117 108 185 86 208 93 285 54 321 71 353 60 390 80V118H0Z" fill="#76a698"/>
        <path d="M0 118 125 114 205 101 231 108 317 79 390 94V118Z" fill="#36655b"/>
        {Array.from({length:13},(_,i)=><path key={i} transform={`translate(${i*6} ${i*6})`} d="M94 135C70 70 187 90 176 39S282 47 283 -15S390 28 401 -22" stroke="#28584e" opacity=".25" fill="none" strokeWidth=".75"/>)}
      </svg>}
      {theme === "food" && <svg className="cp-citrus" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="47" fill="#ffd394" stroke="#ed8129" strokeWidth="4"/>
        {Array.from({length:9},(_,i)=><path key={i} transform={`rotate(${i*40} 50 50)`} d="M50 43 39 13Q50 9 61 13Z" fill="#ed8129"/>)}
      </svg>}
      {theme === "law" && <svg className="cp-columns" viewBox="0 0 110 62" fill="none" stroke="currentColor" aria-hidden="true">
        <path d="M4 58H106M9 54H101M10 20H100L55 4 10 20ZM12 24H98"/>
        {[16,34,52,70,88].map(x=><path key={x} d={`M${x} 26v25h6V26m-9 0h12`}/>)}
      </svg>}
      {theme === "sports" && <svg className="cp-track" viewBox="0 0 132 80" aria-hidden="true">
        {[0,1,2,3,4].map(i=><path key={i} transform={`translate(${i*13} 0)`} d="M0 86Q52 70 65 -8" fill="none" stroke="currentColor"/>)}
      </svg>}
      {theme === "commerce" && <small>SELECT STORE</small>}
      {theme === "editorial" && <small>DAILY OBSERVER</small>}
      {sites[theme].layout === "compact" && section && <small>{section}</small>}
    </header>
  );
}

type PageBlock = { type: "paragraph" | "heading"; text: string } | { type: "list"; items: string[] };

function browserPageBlocks(content: string): PageBlock[] {
  const normalized = normalizeBilingualTextInput(content);
  // Avoid separating a shared bilingual translation from its original.
  if (splitBilingualText(normalized)) return [{ type: "paragraph", text: normalized }];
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

function SafariWebpage({ item, site }: { item: SafariPageItem; site: Identity }) {
  const title = readBrowserText(item.title);
  const { theme, name } = site;
  const masthead = name || (theme === "neutral" && site.host && !/\bexample\./.test(site.host)
    ? site.host.split(".")[0] : sites[theme].name);
  const film = theme === "film" && title.title.match(/^《([^》]+)》\s*(.+)$/);
  const parts = theme === "map" || theme === "military" || theme === "guide" || theme === "health"
    ? title.title.match(/^(.{2,24}[\u3400-\u9fff])\s+([\u3400-\u9fff].{3,})$/) : null;
  const isQuestion = theme === "health" && /[?？]|[吗呢么]$|能否|是否|可不可以|怎么办|如何|为什么|怎么|多久|多少|哪种|什么/.test(title.title);
  const body = item.content?.trim();
  const blocks = body && body !== item.title.trim() ? browserPageBlocks(body) : [];
  const checks = theme === "guide" ? [...new Set(body?.match(/冷车胎压|防冻液(?:冰点)?|(?:雨刮)?玻璃水|蓄电池|刹车片|机油|轮胎|制动液|空调滤芯/g) || [])] : [];
  const topic = theme === "health" && parts ? parts[1] : "";
  return (
    <div className="cp-safari-reading-page" data-theme={theme} data-health-qa={isQuestion || undefined} style={{ "--site-accent": sites[theme].color } as CSSProperties} data-layout={sites[theme].layout}>
      <SiteBanner theme={theme} name={masthead} />
      <article className="cp-safari-site-article">
        <header className="cp-safari-article-heading">
          {sites[theme].layout !== "compact" && sites[theme].section && (
            <div className="cp-safari-article-kicker">{sites[theme].section}</div>
          )}
          {isQuestion ? <div className="cp-question-label">
            <span>读者提问</span>{topic && <small>{topic}</small>}
            <svg width="65" height="42" viewBox="0 0 65 42" fill="none" aria-hidden="true">
              <path d="M27 20a11 11 0 0 1 11-11h13a11 11 0 0 1 11 11v4a11 11 0 0 1-9 11v6l-9-6h-6a11 11 0 0 1-11-11z" fill="#b6e4d8"/>
              <path d="M2 13Q2 2 14 2h16q12 0 12 11v4q0 11-12 11H19l-9 7v-8Q2 25 2 17Z" fill="#fff" stroke="#298579" strokeWidth="1.5"/>
              <path d="M13 12h18M13 18h11" stroke="#298579" strokeLinecap="round" strokeWidth="2"/>
            </svg>
          </div> : topic && <div className="cp-topic">{topic}</div>}
          <h1>{isQuestion ? (parts?.[2] || title.title).replace(/([^？?。！!])$/, "$1？") : topic && parts ? parts[2] : film ? <><span className="cp-film-title">{film[1]}</span>{film[2]}</> : parts ? <>{parts[1]}<span className="cp-title-line">{parts[2]}</span></> : title.title}</h1>
          {title.translation && <p className="cp-safari-article-subtitle">{title.translation}</p>}
        </header>
        {checks.length >= 2 && <section className="cp-maintenance"><strong>检查清单</strong>
          <ul>{checks.map(item=><li key={item}>{item}</li>)}</ul></section>}
        {isQuestion && blocks.length > 0 && <div className="cp-answer-label">健康解答</div>}
        <div className="cp-safari-reading-body">
          {!blocks.length && <p className="cp-safari-no-content">这条记录没有保存网页正文。</p>}
          {blocks.map((block, index) => {
            if (block.type === "heading") return <h2 key={index}><CheckPhoneBilingualText text={block.text} tone="browser" /></h2>;
            if (block.type === "list") return <ul key={index}>{block.items.map((text, i) => <li key={i}><CheckPhoneBilingualText text={text} tone="browser" /></li>)}</ul>;
            if (theme === "map" && !title.translation && !splitBilingualText(block.text)) {
              const rows = block.text.split(/(?<=[。；])|\n/).filter(Boolean);
              return <div className="cp-place-details" key={index}>{rows.map((row, i) => <p key={i}><MapPin size={16}/>{row}</p>)}</div>;
            }
            return <p key={index}><CheckPhoneBilingualText text={block.text} tone="browser" /></p>;
          })}
        </div>
      </article>
    </div>
  );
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
    setLoading(true);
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
  const history = payload?.history ?? [];
  const bookmarks = payload?.bookmarks ?? [];
  const query = searchText.trim().toLocaleLowerCase();
  const visibleHistory = history.filter((item) => !query || `${item.title} ${item.urlLabel}`.toLocaleLowerCase().includes(query));
  const visibleBookmarks = bookmarks.filter((item) => !query || `${item.title} ${item.urlLabel} ${item.categoryLabel}`.toLocaleLowerCase().includes(query));
  const visibleItems = activeTab === "history" ? visibleHistory : visibleBookmarks;
  const formatVisitedAt = (value: string) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    return new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
  };
  const restoreList = useCallback((node: HTMLDivElement | null) => {
    if (node && !selectedItem) node.scrollTop = offsets.current[activeTab];
  }, [activeTab, selectedItem]);
  const articleTitle = selectedItem ? readBrowserText(selectedItem.title) : null;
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
            {activeTab === "history" && visibleHistory.map((item) => {
              return (
                <article key={item.id} data-list-item={item.id} className="cp-safari-row">
                  <button type="button" className="cp-safari-row-main" onClick={() => { setSelectedItem(item); setForwardItem(null); }}>
                    <SiteIcon theme={siteOf(item).theme} />
                    <span className="cp-safari-row-copy">
                      <span className="cp-safari-row-title truncate">{readBrowserText(item.title).title}</span>
                      <span className="cp-safari-row-url">{item.urlLabel}</span>
                      {item.content?.trim() ? <span className="cp-safari-row-snippet">{readBrowserText(item.content).title}</span> : null}
                      <time className="cp-safari-row-time">{formatVisitedAt(item.createdAt)}</time>
                    </span>
                    <span className="cp-safari-row-meta" aria-hidden="true"><ChevronRight size={16} /></span>
                  </button>
                </article>
              );
            })}
            {activeTab === "bookmarks" && visibleBookmarks.map((item) => {
              return (
                <article key={item.id} data-list-item={item.id} className="cp-safari-row cp-safari-bookmark-row">
                  <button type="button" className="cp-safari-row-main" onClick={() => { setSelectedItem(item); setForwardItem(null); }}>
                    <SiteIcon theme={siteOf(item).theme} />
                    <span className="cp-safari-row-copy">
                      <span className="cp-safari-row-title truncate">{readBrowserText(item.title).title}</span>
                      <span className="cp-safari-row-url">{item.urlLabel}</span>
                    </span>
                    <span className="cp-safari-row-meta" aria-hidden="true"><ChevronRight size={16} /></span>
                  </button>
                </article>
              );
            })}
          </section>
        )}
        </>}
      </div>
      {confirmClearOpen && <ConfirmDialog title="清空浏览器内容？" message="确认后会清空当前浏览器缓存。之后重新刷新时，不会再带入旧浏览内容。" variant="danger" confirmLabel="确认清空" cancelLabel="取消" onConfirm={handleClear} onCancel={() => setConfirmClearOpen(false)} />}
    </div>
  );
  return (
    <BrowserApp
      owner={character.id}
      onClose={onBack}
      ordinary={ordinary}
      ordinaryToolbar={{
        address: selectedItem?.urlLabel,
        reading: !!selectedItem,
        theme: selectedItem ? siteOf(selectedItem).theme : undefined,
        notes: selectedItem ? getReaderNotes(selectedItem) : undefined,
        onBack: selectedItem ? () => { setForwardItem(selectedItem); setSelectedItem(null); } : onBack,
        onForward: !selectedItem && forwardItem ? () => { setSelectedItem(forwardItem); setForwardItem(null); } : undefined,
        share: selectedItem && articleTitle ? { title: articleTitle.title, text: selectedItem.urlLabel } : undefined,
        onRefresh: handleRefresh,
        refreshDisabled: loading,
        onBookmarks: () => { setSelectedItem(null); setForwardItem(null); setActiveTab("bookmarks"); },
      }}
    />
  );
}
