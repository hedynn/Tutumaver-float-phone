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
// A performance or exhibition can simply be the occasion for a separate
// lifestyle article. Discount event cues only when an accessory/etiquette
// topic is actually the subject, not an exhibition about those objects.
const eventAccessory = /送花|献花|花束|花材|花礼|鲜花|送礼|礼物|伴手礼|穿搭|着装|观演礼仪|观展礼仪|观看礼仪|\b(?:bouquets?|florals?|gift[- ]giving|outfit|dress code|audience etiquette)\b/i;
const accessoryAdvice = /指南|攻略|礼仪|搭配|挑选|选择|包装|技巧|建议|怎么|如何|注意事项|\b(?:guide|tips|etiquette|pairing|styling|choosing|wrapping)\b/i;
const actualEvent = /票务|门票|票价|购票|订票|售票|开票|检票|预约入场|节目单|演出排期|演出(?:安排|时间|日程)|展演日历|演出(?:介绍|信息)|展览(?:安排|时间|日程|详情|介绍|参观|观赏|游览|导览)|(?:鲜花|花艺|花卉|花束|穿搭)(?:艺术)?(?:展览|展会)|参展|舞段(?:编排|结构|赏析)|\b(?:tickets?|showtimes?|programme|schedule|lineup)\b/i;
const belongsTo = (host: string, domain: string) => host === domain || host.endsWith("." + domain);

// Classify the page as a whole: unambiguous source identity, then topic and
// category, then weaker URL/body context. A generic word such as 社区 must
// not beat a page full of concrete service/device evidence.
export function chooseCheckPhoneBrowserTheme<T extends string>(
  { title, category, publisher = "", hostname = "", path = "", content }: BrowserThemeSignals,
  classify: (label: string) => T | readonly T[] | undefined,
): T | "map" | "health" | "neutral" {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  const trustedMap = ["amap.com", "map.baidu.com", "map.qq.com", "maps.apple.com", "openstreetmap.org"].some(domain => belongsTo(host, domain))
    || /^(?:(?:maps|www)\.)?google\.(?:com|[a-z]{2}|com\.[a-z]{2}|co\.[a-z]{2})$/.test(host) && /^\/maps(?:\/|$)/i.test(path);
  const trustedHealth = ["dxy.cn", "dxy.com", "chunyuyisheng.com", "youlai.cn", "msdmanuals.com", "mayoclinic.org"].some(domain => belongsTo(host, domain));
  if (trustedMap || mapPublisher.test(publisher)) return "map";
  if (trustedHealth || healthPublisher.test(publisher)) return "health";

  const scores = new Map<string, number>();
  const add = (theme: string, weight: number) => scores.set(theme, (scores.get(theme) || 0) + weight);
  const matches = (value: string): readonly string[] => {
    const found = classify(value);
    return Array.isArray(found) ? found : found == null ? [] : [found as string];
  };
  const signals: Array<[string, number]> = [
    [title, 40], [category || "", 25], [publisher, 18],
    [host, 14], [path, 8], [(content || "").slice(0, 600), 6],
  ];
  const weakScores = new Map<string, number>();
  const accessoryGuide = eventAccessory.test(title) && accessoryAdvice.test(title) && !actualEvent.test(title);
  for (const [text, base] of signals) {
    if (!text) continue;
    for (const theme of new Set(matches(text))) {
      const weight = base;
      // Generic 社区 is ambiguous, but the exact publisher label 社区广场 is a known forum masthead.
      // Do not grant the same weight to a bare title/body mention or property portal.
      const weak = theme === "social" && /社区/.test(text) && !(base === 18 && text.trim() === "社区广场") && !/论坛|帖子|社交|微博|小红书|抖音|bilibili|youtube|reddit|community|forum|social/i.test(text)
        || theme === "guide" && /冬季保养/.test(text) && !/汽车|车主|车型|用车|胎压|防冻液|\b(?:car|auto|vehicle)\b/i.test(text)
        || theme === "events" && accessoryGuide;
      if (weak) weakScores.set(theme, Math.max(weakScores.get(theme) || 0, Math.min(weight, 4)));
      else add(theme, weight);
    }
  }
  // The same generic label repeated across fields is still one weak clue.
  for (const [theme, weight] of weakScores) add(theme, weight);

  // Structural evidence uses independent signals rather than a single broad
  // keyword. Keep site/subject evidence distinct from background mentions.
  const heading = [title, category || ""].join(" ");
  const context = [publisher, (content || "").slice(0, 600)].join(" ");
  if (healthTopic.test(title)) add("health", 75);
  // Differentiate health/recovery guides from event listings, and vocabulary
  // explanations from articles which merely mention an event. These are
  // subject signals, independent of whether the simulated URL survived.
  if (/(?:肌肉|肌群|关节|足踝|小腿|足底|膝盖|肌腱|筋膜|韧带|拉伤|扭伤|运动损伤).{0,20}(?:护理|康复|恢复|热敷|冷敷|拉伸|浸泡|按摩|理疗|疼痛)/.test(title)) add("health", 75);
  if (/(?:术语|词条|词义|词源|释义|含义|用法|规范区分|区别)/.test(title) &&
      /核心词条|术语释义|词源|词义|释义|常见误区/.test(context)) add("dictionary", 85);
  if (mapQuestion.test(title)) add("map", 70);
  if (/军网|军事|国防|军队|军训|部队|作战训练|\b(?:military|defense|army)\b/i.test(heading)) add("military", 28);
  if (/智能家居|智能家电|家用空调|地暖温控|智能门锁|设备配网|全屋智能|\b(?:smarthome|homekit|homeassistant|mijia)\b/i.test(heading)) add("home", 55);
  if (/论坛|帖子|社交|微博|小红书|抖音|bilibili|youtube|reddit|\b(?:forum|social)\b/i.test(heading)) add("social", 55);
  const propertySignals = [
    /物业服务|物业管家|业主门户|智慧社区|住宅物业/,
    /温控|地暖|供暖|新风|空调/,
    /门禁|门锁|地锁|车位管理/,
    /报修|工单|维修|物业缴费/,
  ];
  const propertyCount = propertySignals.filter(pattern => pattern.test(heading + " " + context)).length;
  if (propertyCount >= 2 || (/^smart\./i.test(host) && /家居|家电|温控|门锁|新风/.test(heading + " " + context))) add("home", 55);

  // A lone generic cue (社区 / 冬季保养) is not enough to identify a site.
  let best = "neutral", bestScore = 4;
  for (const [theme, score] of scores) if (score > bestScore) { best = theme; bestScore = score; }
  return best as T | "map" | "health" | "neutral";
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

// Allow the same opening-hours vocabulary in details and title qualifiers.
const mapHoursLabel = /(?:营业(?:时间(?:段)?|时段|时刻)?[^\S\r\n]*(?:[/／、与及和或]|以及)[^\S\r\n]*(?:对外)?开放(?:时间(?:段)?|时段|时刻)?|(?:对外)?开放(?:时间(?:段)?|时段|时刻)?[^\S\r\n]*(?:[/／、与及和或]|以及)[^\S\r\n]*营业(?:时间(?:段)?|时段|时刻)?|营业(?:时间(?:段)?|时段|时刻)|(?:对外|预约)?开放(?:时间(?:段)?|时段|时刻)|通行时间|入场时间)/;
const mapTitleQualifier = new RegExp(`(?:${mapHoursLabel.source}|周边停车场(?:位置)?|附近停车场(?:位置)?|停车场位置|停车(?:入口|指引|信息|位置)|入口信息|入场方式|到达方式|地点详情|地址(?:与路线)?|交通(?:与限行提示|指南|提示|信息)|导航攻略|路线(?:指南|指引|详情)?)\\s*[:：]?`);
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
  address: /^(?:地点|地点名称|地点信息|详细地址|地址|地址信息|所在位置|地理位置|导航地址|目的地)$/,
  hours: new RegExp(`^(?:${mapHoursLabel.source})$`),
  entrance: /^(?:入口信息|出入口(?:信息|位置)?|入口(?:位置)?|入场方式|步行入口|进场路线|主入口|入口指引)$/,
  parking: /^(?:停车信息|周边停车场|附近停车场|停车场位置|停车场|停车入口|停车费用|停车收费|停车方式|停车指引|停车位(?:信息)?|停车)$/,
  route: /^(?:驾车路线|步行路线|交通方式|到达方式|交通提示|交通信息|交通与限行提示|限行提示|限行信息|线路|路线|公共交通|导航路线|交通)$/,
};
const fieldMarker = /(^|[\r\n；;。])[^\S\r\n]*(?:\*\*)?([^\n\r：:*；;。]{1,20})(?:\*\*)?[:：][^\S\r\n]*/g;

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
