type BrowserThemeSignals = {
  title: string;
  category?: string;
  publisher?: string;
  hostname?: string;
  path?: string;
  content?: string;
};

const healthPublisher = /^(?:丁香医生|丁香园|春雨医生|有来医生|默沙东诊疗手册|妙佑医疗国际)(?:\s|[·｜|—：:]|$)/;
const mapPublisher = /^(?:高德地图|百度地图|腾讯地图|苹果地图|Google Maps|OpenStreetMap)(?:\s|[·｜|—：:]|$)/i;
const healthTopic = /生理期|月经|经前(?:综合征|期)|经期|痛经|内分泌|妇科|胃酸反流|(?:发热|发烧|腹痛|咳嗽|感冒|头痛|过敏).{0,8}(?:症状|治疗|护理|就诊)|就医|用药|诊疗|药物剂量|\b(?:pms|dysmenorrhea|menstrual|clinical|dosage)\b/i;
const mapQuestion = /(?:周边|附近|最近).{0,5}(?:停车场|停车点|出入口)|停车(?:入口|指引|位置|地址|路线)|(?:车站|剧院|大楼|商场|公园|医院|机场|小区|校区|入口).{0,12}(?:怎么走|如何到达)|路线规划|导航位置|通行指引|(?:from\s+.+\s+to\s+.+\s+)?\b(?:parking\s+(?:entrance|directions)|driving\s+directions)\b/i;
const belongsTo = (host: string, domain: string) => host === domain || host.endsWith("." + domain);

export function chooseCheckPhoneBrowserTheme<T>(
  { title, category, publisher = "", hostname = "", path = "", content }: BrowserThemeSignals,
  classify: (label: string) => T | undefined,
): T | "map" | "health" | "neutral" {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  // A restaurant on a map and a dietary question on a health site use the
  // publishing site's presentation. Match DNS boundaries, not URL keywords.
  const trustedMap = ["amap.com", "map.baidu.com", "map.qq.com", "maps.apple.com", "openstreetmap.org"].some(domain => belongsTo(host, domain))
    || /^(?:(?:maps|www)\.)?google\.(?:com|[a-z]{2}|com\.[a-z]{2}|co\.[a-z]{2})$/.test(host) && /^\/maps(?:\/|$)/i.test(path);
  if (trustedMap || mapPublisher.test(publisher)) return "map";

  // A topic-specific headline beats broad style words such as 饮食 or 火锅.
  // An explicit navigation question on a general site is still a route page.
  if (mapQuestion.test(title)) return "map";
  const trustedHealth = ["dxy.cn", "dxy.com", "chunyuyisheng.com", "youlai.cn", "msdmanuals.com", "mayoclinic.org"].some(domain => belongsTo(host, domain));
  if (trustedHealth || healthPublisher.test(publisher) || healthTopic.test(title)) return "health";

  for (const label of [title, category, publisher, host, path, content?.slice(0, 300)]) {
    if (!label) continue;
    const theme = classify(label);
    if (theme) return theme;
  }
  return "neutral";
}

/** Recover a display heading only when the saved title is the site's own name
 * and the body contains an explicit subject. Never rewrite saved text. */
export function recoverCheckPhoneBrowserHeadline(title: string, publisher: string, theme: string, content: string, path: string): string {
  if (theme !== "map" && theme !== "health") return title;
  // A home page or a general FAQ can legitimately use the site name as its title.
  if (!path || /^\/(?:index(?:\.[a-z0-9]+)?|home|faq|help)?\/?$/i.test(path)) return title;
  const samePublisher = !!publisher && title.trim() === publisher.trim();
  const knownPublisher = theme === "map" ? mapPublisher : healthPublisher;
  // The publisher patterns also accept suffixes for classification. Recovery
  // needs the entire publisher name, not a real headline beginning with it.
  const matched = title.trim().match(knownPublisher);
  const exactKnownBrand = matched?.[0].trim() === title.trim();
  // A cloned siteTitle may itself be the correct article title. For unfamiliar
  // names require an explicit institution/source-like name, not a topic label.
  const sourceName = theme === "health"
    ? /^(?:[^？?：:；;]{2,24})(?:医院|健康中心|医疗中心|医学中心|健康网|诊所|健康科普网|健康频道)$/
    : /^(?:[^？?：:；;]{2,18})(?:地图|导航)$/;
  const titleLooksLikeTopic = /指南|建议|护理|注意事项|攻略|问答|怎么|如何|为什么|是否|能否|[？?]/.test(title);
  if (!exactKnownBrand && !(samePublisher && sourceName.test(title.trim()) && !titleLooksLikeTopic)) return title;
  const lines = content.split(/\r?\n/).slice(0, 6);
  const candidates = theme === "map"
    ? lines.flatMap(line => splitCheckPhoneMapParagraph(line).flatMap(part =>
        part.type === "detail" && part.kind === "address" && /^(?:地点名称|地点|目的地)$/.test(part.label)
          ? [part.text.replace(/[；;。]$/, "").trim()] : []))
        .filter(value => value.length >= 2 && value.length <= 80 && !/[；;。\n]/.test(value))
    : lines.flatMap(line => {
        const value = line.trim().match(/^(?:常见问题|读者提问|问题)[：:]\s*(.{4,150}[？?])$/)?.[1]?.trim();
        return value ? [value] : [];
      });
  const distinct = [...new Set(candidates)].filter(value => value !== title.trim() && value !== publisher.trim());
  return distinct.length === 1 ? distinct[0] : title;
}

const mapTitleQualifier = /(?:营业时间|开放时间|周边停车场(?:位置)?|附近停车场(?:位置)?|停车场位置|停车(?:入口|指引|信息|位置)|入口信息|入场方式|到达方式|地点详情|地址(?:与路线)?|交通(?:与限行提示|指南|提示|信息)|导航攻略|路线(?:指南|指引|详情)?)\s*[:：]?/;
const titleDivider = /\s*[｜|·：:，、；;]\s*|\s+/;
const startQualifier = new RegExp("^(?:" + mapTitleQualifier.source + ")");

/** Split only an unambiguous place + known qualifiers, never a natural-language title. */
export function getCheckPhoneMapHeadline(title: string): { title: string; subtitle?: string; section: string } {
  const inline = title.trim();
  const route = /^(?:从.{1,28}(?:到|至)|.{1,28}→)|路线规划|换乘路线/.test(inline);
  if (route) return { title, section: "路线指引" };
  const divider = new RegExp(titleDivider.source, "g");
  for (const split of inline.matchAll(divider)) {
    const first = inline.slice(0, split.index).trim();
    const rest = inline.slice(split.index + split[0].length).trim();
    if (first.length < 2 || first.length > 32 || !startQualifier.test(rest) || /[。？！?]|(?:怎么|如何|哪里|有哪些)$/.test(first)) continue;
    const labels = rest.split(titleDivider).filter(Boolean);
    const allQualifiers = labels.every(segment => new RegExp("^(?:" + mapTitleQualifier.source + ")$").test(segment));
    return { title: first, subtitle: allQualifiers ? labels.join(" · ") : rest, section: "地点详情" };
  }
  return { title, section: "地点与路线" };
}

export type CheckPhoneMapDetailKind = "address" | "hours" | "entrance" | "parking" | "route";
export type CheckPhoneMapParagraphPart =
  | { type: "text"; text: string }
  | { type: "detail"; kind: CheckPhoneMapDetailKind; label: string; text: string };

const mapLabels: Record<CheckPhoneMapDetailKind, RegExp> = {
  address: /^(?:地点|地点名称|详细地址|地址|所在位置|导航地址|目的地)$/,
  hours: /^(?:营业时间|营业与开放|营业及开放|对外开放时间|开放时间|营业时段|开放时段|营业时刻)$/,
  entrance: /^(?:入口信息|出入口|入口|入场方式|步行入口|进场路线|主入口|入口指引)$/,
  parking: /^(?:停车信息|周边停车场|附近停车场|停车场位置|停车场|停车入口|停车费用|停车方式|停车指引|停车)$/,
  route: /^(?:驾车路线|步行路线|交通方式|到达方式|交通提示|交通信息|限行提示|限行信息|线路|路线|公共交通|导航路线|交通)$/,
};
const fieldMarker = /(^|[\r\n；;。])[^\S\r\n]*(?:\*\*)?([^\n\r：:*；;。]{1,10})(?:\*\*)?[:：][^\S\r\n]*/g;

export function splitCheckPhoneMapParagraph(paragraph: string): CheckPhoneMapParagraphPart[] {
  const matches = Array.from(paragraph.matchAll(fieldMarker)).flatMap(match => {
    const label = match[2].trim();
    const kind = (Object.keys(mapLabels) as CheckPhoneMapDetailKind[]).find(key => mapLabels[key].test(label));
    return kind ? [{ label, kind, start: match.index + match[1].length, end: match.index + match[0].length }] : [];
  });
  if (!matches.length) return [{ type: "text", text: paragraph }];
  const parts: CheckPhoneMapParagraphPart[] = [];
  const lead = paragraph.slice(0, matches[0].start).trim();
  if (lead) parts.push({ type: "text", text: lead });
  for (const [i, match] of matches.entries()) {
    const end = matches[i + 1]?.start ?? paragraph.length;
    const text = paragraph.slice(match.end, end).trim();
    if (text) parts.push({ type: "detail", label: match.label, kind: match.kind, text });
    else parts.push({ type: "text", text: paragraph.slice(match.start, end).trim() });
  }
  return parts;
}
