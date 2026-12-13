import { translateSocialPost } from "./social-publication";
import {contentQuantity,quantityPrompt} from "./content-quantity";
import { loadTheqooPrompt } from "./theqoo-prompt-settings";
import { forumMaterialCandidates, forumMaterialText } from "./theqoo-materials";
import { worldlineContextForApp } from "./worldline-storage";
import { schedulePublicContentSuffix } from "./schedule-public-content";
import { calendarPublicClues } from "./calendar-public-clues";
import { isPublicCalendarItem } from "./calendar-master";
import { theqooPostLanguage } from "./theqoo-storage";
import { boundSocialWorldBooks, migrateSocialWorldBooks } from "./social-worldbook-bindings";
import { sendLLMRequest } from "./chat-engine";
import { loadApiConfigs, loadBindingConfig, loadPresets, resolveBinding } from "./settings-storage";
import { loadOwnerCalendarPlans } from "./calendar-storage";
import { loadCharacters } from "./character-storage";
import type { TheqooComment, TheqooPost, TheqooForumLanguage } from "./theqoo-storage";
import { refreshCommentTimes, refreshPostTimes } from "./social-post-time";

/** Categories remain stable internal IDs so old saved posts do not change. */
export function theqooLanguagePrompt(text: string, language: TheqooForumLanguage, bilingual = true): string {
  if (language !== "ja") return text;
  // Never substitute words inside user world books, names, schedules or saved posts.
  return text + `\n本次语言模式为日语论坛。以上模板中的韩语/韩国论坛表达要求改为日语/日本匿名论坛语感；分类 category 的韩文仅是内部代码，必须保留。${bilingual ? "titleOriginal/bodyOriginal/original 字段输出自然日语，Translated/translated 字段输出简体中文。中文保留日语表达顺序、自然省略与含蓄，不套用韩网口癖或中国网络梗。" : "全部帖子与评论只生成简体中文，不生成日文或韩文副本，可保留日网表达语感。"} 世界书、既有帖子和日程中的人物国籍、国家地点、语言事实原样遵守，不能因为论坛语言改变世界设定。`;
}

const pickText = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

function selectedWorldBookText(_legacyIds: string[], query = "") {
  const candidates = forumMaterialCandidates(boundSocialWorldBooks("theqoo"), query, () => 1);
  return forumMaterialText(candidates, candidates.filter(e=>e.rank>0).slice(0,6).map(e=>e.id));
}

export const THEQOO_CATEGORIES = ["HOT", "뉴스", "정보", "생활", "잡담", "유머", "뷰티", "영화·방송", "아이돌"] as const;
export type TheqooSourceSettings = { includeCalendar: boolean; includeWeverseSchedule: boolean };

function topicText(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
}

function topicSimilarity(a: string, b: string): number {
  const left = topicText(a), right = topicText(b);
  if (left === right) return left.length >= 5 ? 1 : 0;
  if (left.length < 8 || right.length < 8) return 0;
  const grams = (value: string) => Array.from({ length: value.length - 1 }, (_, i) => value.slice(i, i + 2));
  const counts = new Map<string, number>();
  for (const gram of grams(left)) counts.set(gram, (counts.get(gram) || 0) + 1);
  let shared = 0;
  for (const gram of grams(right)) {
    const count = counts.get(gram) || 0;
    if (count) { shared++; counts.set(gram, count - 1); }
  }
  return 2 * shared / (left.length + right.length - 2);
}

function sameTopic(a: Pick<TheqooPost, "titleOriginal" | "titleTranslated" | "topicKey">, b: Pick<TheqooPost, "titleOriginal" | "titleTranslated" | "topicKey">): boolean {
  if (a.topicKey && b.topicKey && topicSimilarity(a.topicKey, b.topicKey) >= 0.72) return true;
  return topicSimilarity(a.titleTranslated || a.titleOriginal, b.titleTranslated || b.titleOriginal) >= 0.7
    || topicSimilarity(a.titleOriginal, b.titleOriginal) >= 0.76;
}

export function dedupeTheqooPosts(posts: TheqooPost[]): TheqooPost[] {
  const result: TheqooPost[] = [];
  const priority = (post: TheqooPost) => (post.favorite ? 2 : 0) + (post.comments.some(c => c.authoredByUser) ? 4 : 0);
  for (const post of posts) {
    if (post.authoredByUser) { result.push(post); continue; }
    const index = result.findIndex(previous => !previous.authoredByUser && sameTopic(previous, post));
    if (index < 0) result.push(post);
    else if (priority(post) > priority(result[index])) result[index] = post;
  }
  return result;
}

function scheduleContext(settings: TheqooSourceSettings): string {
  const now = Date.now();
  const start = new Date(now - 7 * 86400000).toISOString().slice(0, 10);
  const end = new Date(now + 35 * 86400000).toISOString().slice(0, 10);
  const lines: string[] = [];
  const dated: Array<{date:string; text:string}> = [];
  const seen = new Set<string>();
  const add = (owner: string, date: string, title: string, suffix: string) => {
    const key = `${owner}|${date}|${title.normalize("NFKC").replace(/\s/g, "")}`;
    if(seen.has(key))return;seen.add(key);
    dated.push({date,text:`${date} ${owner}：${title.slice(0,80)}${suffix.slice(0,260)}`});
  };
  if (settings.includeCalendar) {
    const owners: ["user" | "character", string, string][] = [
      ["user", "self", "U"],
      ...loadCharacters().slice(0, 12).map(char => ["character" as const, char.id, char.name] as ["character", string, string]),
    ];
    for (const [type, id, name] of owners) {
      for (const plan of loadOwnerCalendarPlans(type, id)) {
        for (const item of plan.items) {
          if (isPublicCalendarItem(item) && item.date >= start && item.date <= end) {
            add(name, item.date, item.title, schedulePublicContentSuffix(item,now,loadCharacters().find(c=>c.id===id)?.timeZone));
          }
        }
      }
    }
  }
  if(settings.includeCalendar) for(const char of loadCharacters().filter(c=>settings.includeCalendar).slice(0,12)) lines.unshift(...calendarPublicClues(char.id,now));
  const nearest = dated.sort((a,b)=>Math.abs(Date.parse(a.date)-now)-Math.abs(Date.parse(b.date)-now)).slice(0,18).map(row=>row.text);
  return [...new Set([...lines.slice(0,2).map(line=>line.slice(0,200)),...nearest])].slice(0,18).map(line=>line.slice(0,340)).join("；").slice(0,2200);
}

function getForumConfig() {
  const configs = loadApiConfigs();
  migrateSocialWorldBooks();
  const selectedId = resolveBinding(loadBindingConfig(), undefined, "theqoo").apiConfigId;
  const config = selectedId ? configs.find(row => row.id === selectedId) : configs.find(row => row.apiKey?.trim()) || configs[0];
  if (!config) throw new Error("请先在小手机设置里配置文字 API。");
  if (!config.apiKey?.trim()) throw new Error(`当前文字 API「${config.name || config.provider}」没有填写 Key。`);
  return config;
}

const opPolicy = `评论区规则：所有分类都允许真实的意见分歧、吐槽、反驳、冷嘲、阴阳、吵架和跑题，不要强行一团和气，也不要为了制造冲突而每条都吵。뉴스 和 정보 的“正经”只限标题和正文：뉴스 正文偏正式新闻转述，정보 正文偏实用资讯/整理；它们的评论区依旧可以很自由，但绝对不能出现原楼主回复。HOT 是专属热议帖，话题有讨论度，但不是从普通板块复制的帖子。생활、잡담、유머、뷰티、영화·방송、아이돌 和 HOT 的评论区可以出现原楼主回来补充或回复，使用 isOP:true 标记；其中 생활 类楼主参与可以更积极一些。世界书决定具体人物、圈内梗、事件和关系，未提供的事实不要自行补成现实新闻。`;

export async function generateTheqooPosts(
  worldBookIds: string[],
  keyword = "",
  sourceSettings: TheqooSourceSettings = { includeCalendar: false, includeWeverseSchedule: false },
  translationEnabled = true,
  recentPosts: TheqooPost[] = [],
  forumLanguage: TheqooForumLanguage = "ko",
  onFollowups?: (rows: Record<string, TheqooComment[]>) => void,
): Promise<TheqooPost[]> {
  const config = getForumConfig();
  const presets = loadPresets();
  const presetId = resolveBinding(loadBindingConfig(), undefined, "theqoo").presetId;
  const preset = presets.find(p => p.id === presetId) ?? presets.find(p => p.builtIn) ?? presets[0] ?? null;
  const direction = loadTheqooPrompt();
  const schedules = scheduleContext(sourceSettings);
  const headlines: string[] = await fetch(`/api/theqoo/trends?language=${forumLanguage}`)
    .then(r => r.ok ? r.json() : null)
    .then(data => Array.isArray(data?.titles) ? data.titles.slice(0, 8).filter((value: unknown): value is string => typeof value === "string") : [])
    .catch(() => []);

  const world = selectedWorldBookText(worldBookIds, keyword || direction);
  const recentBatches = [...new Set(recentPosts.flatMap(post => post.refreshBatch === undefined ? [] : [post.refreshBatch]))].sort((a,b) => b - a).slice(0, 2);
  const refreshBatch = (recentBatches[0] ?? 0) + 1;
  const followupCandidates = onFollowups ? recentPosts.filter(post => recentBatches.includes(post.refreshBatch ?? 0) && post.comments.length >= 5)
    .sort((a,b) => Number(b.comments.some(c => c.pendingRefresh)) - Number(a.comments.some(c => c.pendingRefresh)) || b.createdAt - a.createdAt).slice(0, 3) : [];
  const oldThreads = followupCandidates.map(post => ({ id: post.id, title: post.titleOriginal, language: theqooPostLanguage(post), comments: post.comments.slice(-5).map(comment => comment.original) }));
  const languageRule = translationEnabled
    ? `内容语言：帖子标题、正文、普通评论需要同时给自然韩语和自然简体中文。韩语要像真实韩国匿名论坛网友；中文要准确保留韩网语气。文字图例外：所有文字图只允许简体中文，不要生成韩文，也不要给文字图做翻译。`
    : `内容语言：帖子标题、正文和全部评论只生成简体中文，不要生成任何韩文版本。中文要有“韩网内容翻译成中文后”的语感，可以保留韩国论坛常见的句法、情绪词、ㅋㅋ/ㅠㅠ 等网络感，但正文和回复本体都只写中文。文字图也只允许简体中文。`;

  const searchRule = keyword.trim()
    ? `用户正在搜索：${keyword.trim().slice(0, 160)}。围绕这个关键词从不同角度生成相关帖子，不要把关键词当成真实新闻事实。`
    : `这是随机刷新，按用户内容方向构思不同选题；本轮候选可以取舍，不设新旧话题配额。`;

  const schema = translationEnabled
    ? `只输出 JSON：{"posts":[{"category":"생활","topicKey":"中文事件或话题短语","titleOriginal":"韩文","titleTranslated":"中文","bodyOriginal":"韩文","bodyTranslated":"中文","views":1234,"imageTexts":["中文文字图，可空"],"comments":[{"original":"韩文","translated":"中文","isOP":false}]}]}。`
    : `只输出 JSON：{"posts":[{"category":"생활","topicKey":"中文事件或话题短语","title":"中文","body":"中文","views":1234,"imageTexts":["中文文字图，可空"],"comments":[{"text":"中文","isOP":false}]}]}。`;

  const commentRange=contentQuantity('forumInitial');
  const prompt = `你在生成当代韩国匿名论坛 theqoo 风格内容。时间背景为 ${new Date().toLocaleString("zh-CN",{timeZone:forumLanguage==="ja"?"Asia/Tokyo":"Asia/Seoul"})}，${forumLanguage==="ja"?"日本":"韩国"}。匿名署名统一为 무명의 더쿠。只引用配置绑定中为 theqoo 选择的世界书，不读取其他世界书。\n世界书：\n${world || "无"}\n最近七天该地区已核对日期的新闻标题（只能作为话题线索，不得据此猜测未提供的新闻细节，也不代表论坛热度）：${headlines.length ? headlines.join("；") : "未获取到实时标题，可生成普通日常，但不要虚构真实热点"}\n${searchRule}\n用户内容方向：${direction}\n本轮选题候选（可取舍，不是逐条复述）：在本批直接构思不同的日常话题\n普通板块只能是：뉴스(新闻)、정보(资讯)、생활(生活)、잡담(闲谈)、유머(幽默)、뷰티(美妆)、영화·방송(影视)、아이돌(偶像)。HOT 是独立生成的热议板块，普通板块帖子不能按浏览量复制进 HOT。不要设为 전체。每篇给出具体的中文 topicKey，同一新闻事件、同一个生活故事即使换标题也要用同一个主题，不要拆成多篇。\n${opPolicy}\n${languageRule}\n每篇 ${quantityPrompt(commentRange)} 条完整且不同的匿名评论。少数帖子可以带一张文字图；文字图只写中文，格式 imageTexts:["中文文字内容"]，没有就 []。文字图是公告截图、整理卡或网友自制文字卡，不生成真人照片；偶像板块默认不配图。现实人物和作品的事实不可凭空编造为已发生的新闻；世界书中的虚构设定可自然融入。${schema}`;

  const items: Record<string, unknown>[] = [];
  const recentCount = Math.min(100, recentPosts.length);
  const seenTopics: Pick<TheqooPost, "titleOriginal" | "titleTranslated" | "topicKey">[] = recentPosts.slice(0, recentCount);
  const hotRange=contentQuantity('forumHot'), postRange=contentQuantity('forumPosts');
  const raw = await sendLLMRequest(config, preset, [
    { role: "system", content: theqooLanguagePrompt(prompt, forumLanguage, translationEnabled) +
      `\n在一个响应中生成 ${quantityPrompt(hotRange)} 篇 HOT 和 ${quantityPrompt(postRange)} 篇普通帖，保持各帖内容、译文和评论对应，避免重复已有主题。已有主题：${seenTopics.slice(0, 35).map(post => post.topicKey || post.titleTranslated || post.titleOriginal).join("；")}。公开日程：${schedules || "无"}。公开世界背景：${worldlineContextForApp("theqoo", {publicEvents:true, focusText:keyword})}。` +
      (oldThreads.length ? `\n可选给这些旧帖续评，冷帖跳过，每个最多两条。沿用每帖语言。与 posts 一起返回 threads:[{postId,comments:[{original,translated,isOP}]}]，postId 必须原样使用：${JSON.stringify(oldThreads)}` : "") },
    { role: "user", content: "生成本批内容，只输出 JSON。" },
  ], [], undefined, { operation: "generateTheqooPosts",  appId: "theqoo", appTags: ["theqoo", "forum", "anonymous"], skipOutputRegex: true });
  const start = raw.indexOf("{"), end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("没有生成有效帖子。");
  const parsed = JSON.parse(raw.slice(start, end + 1)) as { posts?: unknown[]; threads?: unknown[] };
  let hot = 0, ordinary = 0;
  for (const value of Array.isArray(parsed.posts) ? parsed.posts : []) {
    if (!value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    const titleOriginal = translationEnabled ? pickText(row.titleOriginal, 180) : pickText(row.title, 220) || pickText(row.titleTranslated, 220);
    const titleTranslated = translationEnabled ? pickText(row.titleTranslated, 220) : titleOriginal;
    const body = translationEnabled ? pickText(row.bodyOriginal, 1600) : pickText(row.body, 1800) || pickText(row.bodyTranslated, 1800);
    if (!titleOriginal || !body) continue;
    const candidate = { titleOriginal, titleTranslated: titleTranslated || titleOriginal, topicKey: pickText(row.topicKey, 80) };
    if (seenTopics.some(previous => sameTopic(previous, candidate))) continue;
    const category = (THEQOO_CATEGORIES as readonly string[]).includes(String(row.category)) ? String(row.category) : "잡담";
    if (category === "HOT" ? hot >= (hotRange.max ?? Infinity) : ordinary >= (postRange.max ?? Infinity)) continue;
    if (category === "HOT") hot++; else ordinary++;
    items.push({ ...row, category, topicKey: candidate.topicKey });
    seenTopics.push(candidate);
  }
  if (onFollowups && Array.isArray(parsed.threads)) onFollowups(parseTheqooFollowups(parsed.threads, followupCandidates, 2));

  const now = Date.now();
  const postTimes = refreshPostTimes(items.length, now);
  const posts = items.flatMap((item, index) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const category = (THEQOO_CATEGORIES as readonly string[]).includes(String(row.category)) ? String(row.category) : "잡담";
    const noOP = category === "뉴스" || category === "정보";

    let titleOriginal = "";
    let titleTranslated = "";
    let bodyOriginal = "";
    let bodyTranslated = "";
    if (translationEnabled) {
      titleOriginal = pickText(row.titleOriginal, 180);
      titleTranslated = pickText(row.titleTranslated, 220) || titleOriginal;
      bodyOriginal = pickText(row.bodyOriginal, 1600);
      bodyTranslated = pickText(row.bodyTranslated, 1800) || bodyOriginal;
    } else {
      const title = pickText(row.title, 220) || pickText(row.titleTranslated, 220) || pickText(row.titleOriginal, 220);
      const body = pickText(row.body, 1800) || pickText(row.bodyTranslated, 1800) || pickText(row.bodyOriginal, 1800);
      titleOriginal = titleTranslated = title;
      bodyOriginal = bodyTranslated = body;
    }
    if (!titleOriginal || !bodyOriginal) return [];

    const postAt = postTimes[index];
    const commentTimes = refreshCommentTimes(postAt, Array.isArray(row.comments) ? row.comments.length : 0, now);
    const comments = Array.isArray(row.comments) ? row.comments.slice(0, commentRange.max ?? undefined).flatMap((comment, cIndex) => {
      if (!comment || typeof comment !== "object") return [];
      const c = comment as Record<string, unknown>;
      const original = translationEnabled ? pickText(c.original, 450) : (pickText(c.text, 500) || pickText(c.translated, 500) || pickText(c.original, 500));
      if (!original) return [];
      const translated = translationEnabled ? (pickText(c.translated, 500) || original) : original;
      return [{
        id: `tqc_${now}_${index}_${cIndex}`,
        original,
        translated,
        createdAt: commentTimes[cIndex],
        authoredByOP: !noOP && c.isOP === true,
      }];
    }) : [];

    const images = Array.isArray(row.imageTexts) && category !== "아이돌"
      ? row.imageTexts.slice(0, 1).flatMap((value, imageIndex) => {
          const text = typeof value === "string"
            ? pickText(value, 600)
            : value && typeof value === "object"
              ? pickText((value as Record<string, unknown>).text, 600) || pickText((value as Record<string, unknown>).translated, 600) || pickText((value as Record<string, unknown>).original, 600)
              : "";
          if (!text) return [];
          return [{ id: `tqi_${now}_${index}_${imageIndex}`, kind: "text" as const, originalText: text, translatedText: text }];
        })
      : [];

    return [{
      forumLanguage: translationEnabled ? forumLanguage : "zh",
      id: `tq_${now}_${index}`,
      category,
      topicKey: pickText(row.topicKey, 80) || titleTranslated,
      titleOriginal,
      titleTranslated,
      bodyOriginal,
      bodyTranslated,
      createdAt: postAt,
      views: Math.max(category === "HOT" ? 12000 : 20, Number(row.views) || Math.floor(1000 + Math.random() * 30000)),
      comments,
      images,
      favorite: false,
      refreshBatch,
    } satisfies TheqooPost];
  });


  return posts;
}

export async function generateTheqooMoreComments(
  post: TheqooPost,
  worldBookIds: string[],
  translationEnabled = true,
  forumLanguage: TheqooForumLanguage = "ko",
): Promise<TheqooComment[]> {
  const originalLanguage = theqooPostLanguage(post);
  const language = originalLanguage === "ja" ? "ja" : "ko";
  translationEnabled = originalLanguage !== "zh";
  const range=contentQuantity('forumMore');
  const config = getForumConfig();
  const world = selectedWorldBookText(worldBookIds, `${post.titleOriginal} ${post.titleTranslated} ${post.bodyOriginal} ${post.bodyTranslated}`);
  const noOP = post.authoredByUser === true || post.category === "뉴스" || post.category === "정보";
  const languageRule = translationEnabled
    ? `每条评论输出自然韩语 original 和准确中文 translated。`
    : `每条评论只输出中文 text，保留韩网翻译腔，不要韩文副本。`;
  const schema = translationEnabled
    ? `{"comments":[{"original":"韩文","translated":"中文","isOP":false}]}`
    : `{"comments":[{"text":"中文","isOP":false}]}`;
  const raw = await sendLLMRequest(config, null, [
    { role: "system", content: theqooLanguagePrompt(`继续生成韩国匿名论坛帖下方此前尚未显示的评论。只参考选中的世界书：${world || "无"}。帖子分类：${post.category}。${opPolicy}内容风格：${loadTheqooPrompt()}。续写 ${quantityPrompt(range)} 条不同的匿名评论，不要复述已有评论，不要替用户发言，也用户评论是普通网友发言，可以回应也可以忽略；如果是用户自己的帖子，用户追评就是楼主补充，更容易被注意，但不保证回复。${noOP ? "不能生成楼主回复，isOP 全部为 false。" : "可以自然出现原楼主补充，但不强制。"}${languageRule}只输出 JSON：${schema}。` , language, translationEnabled) },
    { role: "user", content: JSON.stringify({ title: translationEnabled ? post.titleOriginal : post.titleTranslated || post.titleOriginal, body: translationEnabled ? post.bodyOriginal : post.bodyTranslated || post.bodyOriginal, recentComments: post.comments.slice(-22).map(c => ({ text: translationEnabled ? c.original : c.translated || c.original, isOP: post.authoredByUser ? c.authoredByUser === true : c.authoredByOP === true })) }) },
  ], [], undefined, { operation: "generateTheqooMoreComments",  appId: "theqoo", appTags: ["theqoo", "comments"], skipOutputRegex: true });
  const start = raw.indexOf("{"), end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("评论生成失败，请重试。");
  const parsed = JSON.parse(raw.slice(start, end + 1)) as { comments?: unknown[] };
  if (!Array.isArray(parsed.comments)) throw new Error("本次未生成有效评论。");
  const now = Date.now();
  const comments = parsed.comments.slice(0, range.max ?? undefined).flatMap((value, index) => {
    if (!value || typeof value !== "object") return [];
    const row = value as Record<string, unknown>;
    const original = translationEnabled ? pickText(row.original, 450) : (pickText(row.text, 500) || pickText(row.translated, 500) || pickText(row.original, 500));
    if (!original) return [];
    return [{ id: `tqm_${now}_${post.id}_${index}`, original, translated: translationEnabled ? (pickText(row.translated, 500) || original) : original, createdAt: now + index * 1000, authoredByOP: !noOP && row.isOP === true }];
  });
  return comments;
}

export async function generateTheqooCommentFollowups(
  posts: TheqooPost[],
  worldBookIds: string[],
  translationEnabled = true,
  forumLanguage: TheqooForumLanguage = "ko",
): Promise<Record<string, TheqooComment[]>> {
  const pending = posts.filter(post => post.comments.some(c => c.authoredByUser && c.pendingRefresh)).slice(0, 6);
  if (!pending.length) return {};
  const config = getForumConfig();
  const world = selectedWorldBookText(worldBookIds, pending.map(p=>`${p.titleOriginal} ${p.titleTranslated} ${p.bodyOriginal}`).join("\n"));
  const input = pending.map(post => ({
    postId: post.id,
    language: theqooPostLanguage(post),
    category: post.category,
    authoredByUser: post.authoredByUser === true,
    title: post.titleOriginal,
    body: post.bodyOriginal.slice(0, 800),
    recentComments: post.comments.slice(-16).map(c => ({
      text: c.original,
      user: c.authoredByUser === true,
      op: post.authoredByUser ? c.authoredByUser === true : c.authoredByOP === true,
      pending: c.pendingRefresh === true,
    })),
  }));

  const languageRule = "每条新增评论输出 original 和 translated。original 使用每帖 language 指定的语言，translated 为简体中文。language=zh 时两者都为中文。";
  const schema = `{"threads":[{"postId":"输入原 ID","comments":[{"original":"该帖语言","translated":"中文","isOP":false}]}]}`;

  const raw = await sendLLMRequest(config, null, [
    {
      role: "system",
      content: `你在模拟匿名论坛下一次“刷新页面”后自然出现的评论增量。只允许使用用户为论坛选择的世界书：${world || "无"}。首页刷新以新帖为主；每个旧帖可选择不新增评论，或者自然新增 1 到 8 条匿名网友评论，不必每帖都有后续。新增评论可以回应用户刚刚留下的 pending 评论，也可以继续原帖其他争论，不要让所有人都机械回复用户同一句。用户在别人的帖子下只是普通网友，可以完全无人回应，楼主也不必回应。用户在自己帖子下的追评是楼主补充，更容易受到关注，但不保证回应。所有评论区都允许吐槽、反驳、冷嘲、阴阳、跑题和小规模吵架，也允许没人站用户这边。${opPolicy}内容风格：${loadTheqooPrompt()}。 如果 authoredByUser:true，原楼主就是用户本人，绝对不能替用户生成任何 isOP:true 的楼主发言；只有 AI 原帖且分类不是 뉴스/정보 时，AI 才可以让原楼主自然回来补充。${languageRule} 每个帖子必须沿用输入 language 指定的语言：ja 的 original 用日语、中文保留日语语感，ko 用韩语；zh 用中文且 original/text 与 translated 一致。不要因本次界面切换改写旧帖语言。只输出 JSON：${schema}`,
    },
    { role: "user", content: JSON.stringify(input) },
  ], [], undefined, { operation: "generateTheqooCommentFollowups",  appId: "theqoo", appTags: ["theqoo", "comments"], skipOutputRegex: true });

  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("后续评论生成失败，请下次刷新重试。");
  const parsed = JSON.parse(raw.slice(start, end + 1)) as { threads?: unknown[] };
  if (!Array.isArray(parsed.threads)) throw new Error("后续评论格式无效，请下次刷新重试。");

  return parseTheqooFollowups(parsed.threads, pending, 8);
}

function parseTheqooFollowups(threads: unknown[], pending: TheqooPost[], limit: number) {
  const result: Record<string, TheqooComment[]> = {};
  const pendingById = new Map(pending.map(post => [post.id, post]));
  const now = Date.now();
  for (const item of threads) {
    if (!item || typeof item !== "object") continue;
    const thread = item as Record<string, unknown>;
    const id = String(thread.postId || "");
    const post = pendingById.get(id);
    if (!post) continue;
    const translationEnabled = theqooPostLanguage(post) !== "zh";
    const noOP = post.authoredByUser === true || post.category === "뉴스" || post.category === "정보";
    const comments = Array.isArray(thread.comments) ? thread.comments.slice(0, limit).flatMap((value, index) => {
      if (!value || typeof value !== "object") return [];
      const row = value as Record<string, unknown>;
      const original = translationEnabled ? pickText(row.original, 450) : (pickText(row.text, 500) || pickText(row.translated, 500) || pickText(row.original, 500));
      if (!original) return [];
      const translated = translationEnabled ? (pickText(row.translated, 500) || original) : original;
      return [{
        id: `tqr_${now}_${id}_${index}`,
        original,
        translated,
        createdAt: now + index * 1000,
        authoredByOP: !noOP && row.isOP === true,
      }];
    }) : [];
    if (!Array.isArray(thread.comments)) continue;
    result[id] = comments;
  }

  // 显式返回空评论也视为本轮已评估；未返回的帖子下次可重试。
  return result;
}



export async function translateForumPost(draft: {title:string;body:string;category:string}, language:TheqooForumLanguage, state:TheqooSourceSettings & {worldBookIds:string[]}) {
  if (draft.title.length > 4000 || draft.body.length > 4000) throw Error("翻译输入过长");
  const target = language === "ja" ? "日语" : "韩语";
  const focus = draft.title+" "+draft.body;
  const result = await translateSocialPost({
    app:"theqoo", fields:[draft.title,draft.body].map(text=>({text,target})), range:contentQuantity("forumInitial"),
    fallback:loadApiConfigs().find(c=>c.apiKey?.trim()),
    audience:theqooLanguagePrompt("只生成匿名网友评论，禁止楼主自答。评论原文使用韩语。"+loadTheqooPrompt(),language),
    context:{ category:draft.category, background:selectedWorldBookText(state.worldBookIds,focus),
      schedule:scheduleContext(state), world:worldlineContextForApp("theqoo",{publicEvents:true,focusText:focus}) },
  });
  const now=Date.now();
  return { title:result.items[0], body:result.items[1], comments:result.comments.map(({original,translated},i)=>({
    id:'tq_initial_'+now+'_'+i, original, translated, createdAt:now+i, authoredByOP:false,
  })) };
}
