"use client";

import "@/styles/reader-pages.css";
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
  map: { name: "城市地图", section: "地点与路线", layout: "compact", icon: MapPin, color: "#167c78", match: /\b(?:maps?|amap|parking|directions|navigation|place)\b|地图|导航|停车场|停车入口|路线规划|导航位置|停车指引/i },
  film: { name: "银幕志", section: "影视评论", layout: "center", icon: Film, color: "#171717", match: /\b(?:movies?|cinema|films?|imdb|tv)\b|电影|影评|剧评|剧情解析|恐怖片|电视剧|影视/i },
  military: { name: "国防资料库", section: "军事资料", layout: "compact", icon: Shield, color: "#1d2c4d", match: /\b(?:mil|military|defense|army)\b|军事|军队|国防|军训|部队|作战训练/i },
  health: { name: "健康读本", section: "健康科普", layout: "compact", icon: HeartPulse, color: "#0c756b", match: /\b(?:health|medical|hospital|clinic|medicine)\b|医疗|健康|经期|月经|宫寒|医院|症状|医学|疾病|诊疗/i },
  food: { name: "寻味江城", section: "美食餐饮", layout: "paper", icon: Utensils, color: "#bd4c19", match: /\b(?:food|recipe|recipes|dining|restaurant)\b|餐厅|美食|火锅|菜谱|餐饮|餐馆|饮食/i },
  law: { name: "法条笔记", section: "法律资料", layout: "compact", icon: Scale, color: "#203759", match: /\b(?:law|legal|court)\b|法律|法规|法院|民法典|律师|诉讼/i },
  finance: { name: "市值观察", section: "金融市场", layout: "compact", icon: TrendingUp, color: "#173853", match: /\b(?:finance|stocks?|bank|funds?|invest)\b|财经|金融|股票|基金|银行|理财|证券|汇率/i },
  education: { name: "自习室", section: "学习资料", layout: "paper", icon: GraduationCap, color: "#325a99", match: /\b(?:edu|education|school|course|study)\b|教育|学习资料|学校|大学|课程|高考|考研|教材/i },
  sports: { name: "终场哨", section: "体育赛事", layout: "compact", icon: Trophy, color: "#175847", match: /\b(?:sports?|nba|football|soccer)\b|体育|运动会|联赛|篮球|足球|赛事|网球/i },
  guide: { name: "Auto Guide", section: "用车指南", layout: "compact", icon: SpeedMark, color: "#191b20", match: /\b(?:auto|autos?|cars?|vehicle|automotive|audi)\b|汽车|防冻液|胎压|车主|车型|用车|冬季保养/i },
  social: { name: "社区广场", section: "社区", layout: "center", icon: MessageCircle, color: "#62577a", match: /\b(?:youtube|bilibili|tiktok|instagram|weibo|reddit|forum|community|social|video)\b|论坛|社交|视频|帖子|社区/i },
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
  const split = splitBilingualText(normalized);
  return { title: split?.original ?? normalized, translation: split?.translated };
}

function classifySiteLabel(label: string) {
  return themes.find(key => sites[key].name === label && key !== "neutral") ?? themes.find(key => sites[key].match?.test(label));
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

const svg=(h:number,s:string)=>'<svg class="scene" viewBox="0 0 393 '+h+'" xmlns="http://www.w3.org/2000/svg">'+s+'</svg>',rep=(n:number,f:(i:number)=>string)=>Array.from({length:n},(_,i)=>f(i)).join('')
const art=svg(207,`<defs><radialGradient id=r><stop stop-color="#784137"/><stop offset="1" stop-color="#171921"/></radialGradient><filter id=n><feTurbulence baseFrequency=".69" numOctaves="3"/></filter></defs><path fill="url(#r)" d="M0 0h393v207H0z"/><circle cx="268" cy="92" r="75" fill="#db5438"/><path fill="#141419" d="M0 167l110-5 120 3 163-13v55H0z"/><path fill="#0e1015" d="M208 170l-27-68 70 16 40 55z"/><path fill="#573931" stroke="#eaa374" d="M220 133l55-14 45 7-56 19z"/><path fill="#231919" stroke="#d9996a" d="M220 133l44 10v46l-44-12zM264 143l56-17v47l-56 16z"/><path fill="#b35036" d="M269 146l47-15v38l-47 15z"/><path fill="none" stroke="#f4bb83" stroke-width="5" d="M263 128c-65-12 53-13-4-23s42-15-4-21"/><g transform="rotate(-19 253 69)"><path fill="#15161a" d="M226 66q-3-21-21-28 25-4 36 5 2-19 18-28l5 28q14-9 33-2l-17 26z"/><path fill="#f1c58d" d="M227 58q24-11 50 1-3 39-24 39t-26-40"/><path d="M234 66l13 3-6 5zm35 0-13 3 6 5zM237 77q16 9 30-1-16 28-30 1" fill="#191618"/></g><path fill="#16171b" d="M0 0h44Q27 71 0 132M393 0h-59q20 85 59 114"/><rect width="393" height="207" filter="url(#n)" opacity=".2"/>`)
const map=svg(194,`<rect width="393" height="194" fill="#edebe5"/><path fill="#d7e4c9" d="M31 77l59-21 11 33-59 22ZM206 0h60l-17 25-45-7ZM306 129l35-16 22 46-35 17Z"/><path stroke="#b4d5e8" stroke-width="30" fill="none" d="M347 -19C254 60 341 93 210 128Q139 145 111 200"/><g stroke="white" fill="none"><path stroke-width="5" d="M0 67L198 0M38 0l66 182M110 0l65 182M173 0l70 183M244 -5l-41 116M356 -4l-49 186M0 143L254 54 400 95M0 181L232 97M215 185L400 114M-2 76L21 118 37 179M311 -4L397 47"/><path stroke-width="9" d="M0 99L249 19 400 62M68 -5l71 194M255 0l19 184M-5 157l403 14"/><path stroke-width="2" fill="#347e78" d="M196 102Q171 80 196 73Q221 80 196 102Z"/><circle cx="196" cy="84" r="4.4"/></g>`)
const car=svg(102,`<g fill="none" stroke="#505052" stroke-width="1.3"><path d="M98 6v87M290 6v87M48 21h296M33 81h327M42 26v51m-4-4 4 4 4-4M38 30l4-4 4 4"/><g stroke="#f4f4f4" stroke-linejoin="round"><path d="M76.5 68L57 65 55 54 60 49 60 36 95 34Q155 5 215 19L256 37Q303 40 328 50L336 66 331 70H312M120 71H269M76.5 69a21.5 21.5 0 0 1 43 0M268.5 69a21.5 21.5 0 0 1 43 0M110 36Q156 11 212 23L239 37Z M168 20L164 36 168 59M234 37l4 22 M121 62l144-3 M128 38h12 M215 38h13 M60 50l20 1 M303 46l20 8h-12Z"/>${[98,290].map(x=>'<g transform="translate('+x+' 64)"><circle r="16.5"/><circle r="9.5"/><path d="M-5 0H5M0-5V5"/></g>').join('')}</g></g>`)
const mountain=svg(189,`<rect width="393" height="189" fill="#e1eee7"/><circle cx="291" cy="63" r="32" fill="#ed9263"/><path d="M0 94L69 42l67 71 63-52 98 66 96-61v128H0" fill="#8eb3a6"/><path d="M0 143L101 74l115 78 78-48 99 19v80H0" fill="#486e62"/><path d="M0 122Q133 211 265 146T393 108v90H0" fill="#184d46"/>${rep(18,i=>'<path fill="none" stroke="#fff" opacity=".32" d="M-10 '+(i*6-30)+'q69 74 104 18t110 6"/>')}`)
const scarf=svg(225,`<rect width="393" height="225" fill="#edeae5"/><g transform="rotate(-19 196 110)">${rep(2,i=>'<g transform="translate('+(120+i*49)+' '+(25+i*6)+')"><rect width="110" height="159" rx="5" fill="'+(i?'#965a44':'#5d3d33')+'"/>'+rep(29,j=>'<path d="M'+j*3.8+' 150v31" stroke="#814535" stroke-width="2"/>')+rep(15,j=>'<path d="M0 '+(10*j+6)+'h109" stroke="#edb996" stroke-width="3" opacity=".45"/>')+'</g>')}<rect x="229" y="124" width="39" height="21" fill="#fff8ed"/></g>`)
const scenes: Partial<Record<SafariTheme,string>> = { film:art, map, guide:car, travel:mountain, commerce:scarf,
food:svg(146,'<rect width="393" height="146" fill="#f9e5c9"/><ellipse cx="202" cy="80" rx="124" ry="62" fill="#50342b"/><ellipse cx="202" cy="72" rx="120" ry="59" fill="#efe5d0"/><ellipse cx="202" cy="72" rx="111" ry="51" fill="#b33e16"/>'+rep(48,i=>'<ellipse transform="rotate('+i*17+' '+(110+i*37%185)+' '+(50+i*19%44)+')" cx="'+(110+i*37%185)+'" cy="'+(50+i*19%44)+'" rx="13" ry="5" fill="'+['#f8d38d','#7a260d','#64802e','#ec6826'][i%4]+'"/>')+'<path d="M252 78L393 4M262 84L396 23" stroke="#482c18" stroke-width="5"/>'),
technology:svg(138,'<rect width="393" height="138" fill="#161632"/>'+rep(95,i=>'<path d="M'+(9+i*4)+' 69v'+(53*Math.sin(i*.41)*Math.sin(i*2))+'" stroke="#b0abff" stroke-width="2.7"/>')),
education:svg(162,'<rect width="393" height="162" fill="#d4e6f2"/><path fill="#809aaa" d="M0 140l393-48v72H0z"/><circle cx="262" cy="70" r="10"/><path d="M262 80v33" stroke="#ba422c" stroke-width="19"/><path d="M131 0v162M262 0v162M0 54h393M0 108h393" stroke="white" fill="none"/>') };
const layouts: Partial<Record<SafariTheme,string>> = {film:"movie", health:"health", map:"map", military:"mil", food:"food", editorial:"news", guide:"auto", technology:"tech", commerce:"shop", travel:"travel", law:"law", finance:"finance", education:"edu", sports:"sports" };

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
  const { icon: Icon, section, color } = sites[theme];
  const scene = scenes[theme];
  const figure = theme === "map" || theme === "travel";
  const body = item.content?.trim();
  const blocks = body && body !== item.title.trim() ? browserPageBlocks(body) : [];
  const checks = theme === "guide" ? [...new Set(body?.match(/冷车胎压|防冻液(?:冰点)?|(?:雨刮)?玻璃水|蓄电池|刹车片|机油|轮胎|制动液|空调滤芯/g) || [])] : [];
  const parts = title.title.match(/^(.{2,24}[一-鿿])\s+([一-鿿].{3,})$/);
  const health = theme === "health";
  const question = health && /[?？]|[吗呢么]$|能否|是否|怎么办|如何|为什么|怎么/.test(title.title);
  const heading = <><h1>{health && parts ? parts[2] : parts && (theme==="guide" || theme==="military")
    ? <>{parts[1]}{theme==="military" && <br/>}<span>{parts[2]}</span></> : title.title}</h1>
    {title.translation && <p>{title.translation}</p>}</>;
  const picture = scene && <div className="illustration" aria-hidden="true" dangerouslySetInnerHTML={{__html:scene}}/>;
  const text = (value:string) => <CheckPhoneBilingualText text={value} tone="browser" />;
  const score = theme==="sports" && !splitBilingualText(body || "") && blocks[0]?.type==="paragraph"
    ? blocks[0].text.match(/^([^\n]{1,18}?)\s+(\d{1,3}\s*[:：]\s*\d{1,3})\s+([^\n]{1,18})$/) : null;
  const quarters = score ? blocks.flatMap(block => block.type==="paragraph"
    ? block.text.split("\n").map(row=>row.match(/^节次\s+(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)$/)).filter((row):row is RegExpMatchArray=>!!row) : []) : [];
  const scores = score ? score[2].split(/[:：]/).map(Number) : [];
  const showTable = score && quarters.length===2 && quarters.every((row,i)=>row[1]===score[i===0?1:3].trim() && row.slice(2).reduce((sum,v)=>sum+Number(v),0)===scores[i]);
  return <div className="tutuma-reader" style={{"--c":color} as CSSProperties}>
    <div className={layouts[theme] || "plain"}>
      {figure ? <figure>{picture}<b>{masthead}</b>{theme==="map" && <small>示意图</small>}</figure> : <>
        {theme!=="film" && <header><span>
          {!["military","editorial","commerce","finance"].includes(theme) && <Icon size={theme==="sports"?17:22}/>}
          {masthead}</span>
          {["technology","finance","education"].includes(theme) && <small>{section}</small>}
        </header>}
        {theme==="military" && <div className="path">资料首页　 /　 军事资料</div>}
        {theme!=="education" && picture}
      </>}
      {score && <div className="line">{score[1]}<b>{score[2]}</b>{score[3]}</div>}
      {health && <div className="q">{question?"读者提问":"健康科普"}{parts && <small>{parts[1]}</small>}{heading}</div>}
      <section>
        {!health && <>
          {!(["military","guide"] as string[]).includes(theme) && <div className="meta">{theme==="film"?masthead+"　 /　 ":""}{section}</div>}
          {heading}
        </>}
        {question && blocks.length>0 && <div className="answer">健康解答</div>}
        {checks.length>=2 && <div className="checks" key={item.id}><strong>检查清单</strong>{checks.map(c=><label key={c}><input type="checkbox"/>{c}</label>)}</div>}
        {theme==="education" && picture}
        {showTable && <dl>{["节次","一","二","三","四",...quarters.flatMap(row=>row.slice(1))].map((v,i)=>i%5?<dd key={i}>{v}</dd>:<dt key={i}>{v}</dt>)}</dl>}
        {!blocks.length && <p>这条记录没有保存网页正文。</p>}
        {blocks.map((block,i)=>{
          if (score && i===0) return null;
          if (block.type==="heading") return <h2 key={i}>{text(block.text)}</h2>;
          if (block.type==="list") return <ul key={i}>{block.items.map((v,j)=><li key={j}>{text(v)}</li>)}</ul>;
          if (theme==="sports" && !splitBilingualText(block.text) && /^节次\s/.test(block.text)) {
            const rest=block.text.split("\n").filter(line=>!/^节次\s/.test(line)).join("\n");
            return rest ? <p key={i}>{text(rest)}</p> : null;
          }
          const trend=theme==="finance" && block.text.match(/^趋势\s+(\S+)\s+(\S+)\s+(\d+(?:\.\d+)?(?: +\d+(?:\.\d+)?){1,11})$/);
          if (trend) {
            const values=trend[3].split(/ +/).map(Number);
            const max=Math.max(1,...values);
            if (Number.isFinite(max)) return <figure key={i}><b>{trend[1]}</b>　<small>{trend[2]}</small>
              <svg className="scene" viewBox="0 0 393 146" role="img" aria-label={trend[3]}>
                {values.map((v,j)=>{
                  const step=393/values.length, h=v/max*102;
                  return <g key={j}><rect x={step*(j+.19)} y={118-h} width={step*.62} height={h} fill={j>=values.length-2?"#c4653e":"#254661"}/>
                    <text x={step*(j+.5)} y="137" textAnchor="middle" fontSize="12">{v}</text></g>;
                })}
              </svg></figure>;
          }
          if (theme==="law" && /^争议焦点/.test(block.text)) return <aside key={i}>{text(block.text)}</aside>;
          if (theme==="commerce" && /^[¥￥$₩€]/.test(block.text)) return <strong key={i}>{text(block.text)}</strong>;
          if (theme==="map" && !splitBilingualText(block.text)) return <div className="cp-place-details" key={i}>{block.text.split(/(?<=[。；])|\n/).filter(Boolean).map((v,j)=><p key={j}><MapPin size={16}/>{v}</p>)}</div>;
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
