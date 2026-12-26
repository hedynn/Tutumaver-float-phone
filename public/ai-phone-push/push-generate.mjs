// lib/chat-timestamp.ts
function stripHallucinatedTimestamps(text) {
  return text.replace(/[（(]\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?(?:\s+[^)）]*)?[)）]\s*/g, "").replace(/\(system\s*time\s*[:：][^)]*\)\s*/gi, "");
}

// lib/chat-quote-protocol.ts
var CHAT_QUOTE_PREVIEW_SOURCE = String.raw`(?:\[[^\[\]\r\n:：]{1,40}\])?[^\]\r\n]*`;
var CHAT_QUOTE_PREFIX_SOURCE = String.raw`\[引用[ \t]*[:：][ \t]*(${CHAT_QUOTE_PREVIEW_SOURCE})\]`;

// lib/chat-literal-regions.ts
function chatLiteralRegions(text, additionalDisplayTags = []) {
  const regions = [];
  const lines = text.matchAll(/[^\n]*(?:\n|$)/g);
  let fence;
  for (const line of lines) {
    if (!line[0]) continue;
    const raw = line[0].replace(/\r?\n$/, "");
    const marker = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/.exec(raw);
    if (!marker) continue;
    if (!fence) {
      if (marker[1][0] === "`" && marker[2].includes("`")) continue;
      fence = { start: line.index, marker: marker[1], info: marker[2].trim() };
    } else if (marker[1][0] === fence.marker[0] && marker[1].length >= fence.marker.length && !marker[2].trim()) {
      regions.push({ start: fence.start, end: line.index + raw.length, kind: "fence", closed: true, info: fence.info });
      fence = void 0;
    }
  }
  if (fence) regions.push({ start: fence.start, end: text.length, kind: "fence", closed: false, info: fence.info });
  const gaps = [];
  let cursor = 0;
  for (const r of regions) {
    if (r.start > cursor) gaps.push([cursor, r.start]);
    cursor = Math.max(cursor, r.end);
  }
  if (cursor < text.length) gaps.push([cursor, text.length]);
  const inline = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g;
  for (const [start, end] of gaps) for (const m of text.slice(start, end).matchAll(inline)) {
    regions.push({ start: start + m.index, end: start + m.index + m[0].length, kind: "inline", closed: true });
  }
  const inRegion = (index) => regions.some((r) => index >= r.start && index < r.end);
  const names = ["pre", "code", "blockquote", "think", "thinking", "thought", ...additionalDisplayTags.filter(Boolean)].map((tag) => tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const tags = new RegExp(String.raw`<(\/?)\s*(${names.join("|")})(?=[\s/>])(?:"[^"]*"|'[^']*'|[^'">])*>`, "gi");
  const stack = [];
  for (const tag of text.matchAll(tags)) {
    if (inRegion(tag.index)) continue;
    const name = tag[2].toLowerCase();
    if (!tag[1]) {
      if (!/\/\s*>$/.test(tag[0])) stack.push({ name, start: tag.index });
    } else {
      const i = stack.map((item2) => item2.name).lastIndexOf(name);
      if (i < 0) continue;
      const item = stack[i];
      stack.splice(i);
      if (!stack.length) regions.push({ start: item.start, end: tag.index + tag[0].length, kind: "html", closed: true, info: name });
    }
  }
  if (stack.length) regions.push({ start: stack[0].start, end: text.length, kind: "html", closed: false, info: stack[0].name });
  return regions.sort((a, b) => a.start - b.start);
}
function explicitQuotedRegions(text) {
  const quoted = [];
  const tests = [
    /^ {0,3}>[^\r\n]*(?:\r?\n|$)/gm,
    /^(?: {4}| {0,3}\t)[^\r\n]*(?:\r?\n|$)/gm,
    /"(?:[^"\\\r\n]|\\.)*"|(?<![A-Za-z0-9_'])'(?:[^'\\\r\n]|\\.)*'(?![A-Za-z0-9_'])|“[^”\r\n]*”|‘[^’\r\n]*’|「[^」\r\n]*」|『[^』\r\n]*』|《[^》\r\n]*》/gu
  ];
  for (const [index, pattern] of tests.entries()) for (const match of text.matchAll(pattern)) {
    if (!/[\[<]/.test(match[0])) continue;
    const start = match.index + (index === 2 ? 1 : 0), end = match.index + match[0].length - (index === 2 ? 1 : 0);
    if (quoted.some((r) => r.start < end && start < r.end)) continue;
    quoted.push({ start, end, kind: "quoted", closed: true });
  }
  return quoted;
}
function executableLiterals(text, additionalDisplayTags = []) {
  const literals = chatLiteralRegions(maskFaceBackticks(text), additionalDisplayTags);
  const quoted = explicitQuotedRegions(text).filter((q) => !literals.some((r) => r.start < q.end && q.start < r.end && !(q.start <= r.start && r.end <= q.end)));
  const remaining = literals.filter((r) => !quoted.some((q) => q.start <= r.start && r.end <= q.end));
  return [...remaining, ...quoted].sort((a, b) => a.start - b.start);
}
function chatDisplayRegions(text, literals = executableLiterals(text)) {
  const out = [];
  const quotes = [...text.matchAll(new RegExp(CHAT_QUOTE_PREFIX_SOURCE, "g"))].map((match) => ({ start: match.index, end: match.index + match[0].length }));
  let quote = 0;
  let open;
  let literal = 0;
  for (const match of text.matchAll(/\[(\/?)(状态栏|内心)\]/g)) {
    const at = match.index;
    while (literals[literal] && literals[literal].end <= at) literal++;
    if (literals[literal] && literals[literal].start <= at) continue;
    while (quotes[quote] && quotes[quote].end <= at) quote++;
    if (quotes[quote] && quotes[quote].start <= at) continue;
    const tag = match[2];
    if (!match[1]) {
      if (!open) open = { tag, start: at, bodyStart: at + match[0].length };
    } else if (open?.tag === tag) {
      out.push({ ...open, bodyEnd: at, end: at + match[0].length, kind: "display", closed: true });
      open = void 0;
    }
  }
  if (open) out.push({ ...open, bodyEnd: text.length, end: text.length, kind: "display", closed: false });
  return out;
}
function extractChatDisplayRegions(text) {
  const regions = chatDisplayRegions(text, executableLiterals(text));
  let cursor = 0, cleaned = "";
  const status = [], inner = [];
  for (const region of regions) {
    if (!region.closed) continue;
    cleaned += text.slice(cursor, region.start);
    cursor = region.end;
    const body = text.slice(region.bodyStart, region.bodyEnd).trim();
    if (!body || /^[（(]\s*(?:历史内容已隐藏|按状态栏契约输出)\s*[）)]$/.test(body)) continue;
    (region.tag === "\u72B6\u6001\u680F" ? status : inner).push(body);
  }
  return { cleaned: (cleaned + text.slice(cursor)).trim(), statusPanel: status.join("\n\n"), innerMonologue: inner.join("\n\n") };
}
function readOnlineThinkingEnvelope(text, tag) {
  const chosen = tag.trim();
  if (!chosen) return { text, thinking: "" };
  const names = chosen === "thinking" ? ["thinking", "thought", "think"] : [chosen.toLowerCase()];
  const literal = chatLiteralRegions(maskFaceBackticks(text), names);
  const blocked = [
    ...chatDisplayRegions(text, literal),
    ...explicitQuotedRegions(text),
    ...[...text.matchAll(new RegExp(CHAT_QUOTE_PREFIX_SOURCE, "g"))].map((m) => ({ start: m.index, end: m.index + m[0].length }))
  ];
  const spans = literal.filter((region) => region.kind === "html" && region.closed && names.includes(region.info ?? "") && !blocked.some((b) => b.start <= region.start && region.start < b.end));
  let cursor = 0, visible = "";
  const thoughts = [];
  for (const span of spans) {
    const source = text.slice(span.start, span.end);
    const open = source.match(/^<[^>]+>/)?.[0] ?? "";
    const close = source.match(/<\/[^>]+>$/)?.[0] ?? "";
    if (open.toLowerCase() !== `<${span.info}>` || close.toLowerCase() !== `</${span.info}>`) continue;
    visible += text.slice(cursor, span.start);
    cursor = span.end;
    const thought = source.slice(open.length, source.length - close.length).trim();
    if (thought) thoughts.push(thought);
  }
  return { text: (visible + text.slice(cursor)).trim(), thinking: thoughts.join("\n\n") };
}
function maskFaceBackticks(text) {
  return text.replace(
    /\((?=[^()\r\n]{2,14}\x60\))(?=[^()\r\n]*[^\x00-\x7F])(?:[\p{P}\p{S}\p{M}ω∀Д]){2,14}\x60\)/gu,
    (face) => face.slice(0, -2) + "\u02CB)"
  );
}
function chatProtocolRegions(text, additionalDisplayTags = []) {
  const literals = executableLiterals(text, additionalDisplayTags);
  const quotes = [...text.matchAll(new RegExp(CHAT_QUOTE_PREFIX_SOURCE, "g"))].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  return [...literals, ...chatDisplayRegions(text, literals), ...quotes];
}
function isChatProtocolStart(regions, start) {
  return !regions.some((region) => region.start <= start && start < region.end);
}

// lib/chat-reply-structure.ts
function field(row) {
  const m = /^([^=＝:：<>[\]{}"`]{1,48}?)\s*[=＝:：]\s*(.*)$/u.exec(row.trim());
  return m?.[1].trim() ? { name: m[1].trim(), value: m[2].trim() } : void 0;
}
function panel(text) {
  const rows = text.trim().split(/\r?\n/);
  if (rows.shift()?.trim() !== "[\u72B6\u6001\u680F]" || rows.pop()?.trim() !== "[/\u72B6\u6001\u680F]") return void 0;
  const fields = rows.filter((row) => row.trim()).map(field);
  if (fields.length < 3 || fields.length > 64 || fields.some((f) => !f)) return void 0;
  const result = fields;
  return new Set(result.map((f) => f.name)).size === result.length ? result : void 0;
}
function scanPanels(text) {
  const matches = [];
  let open;
  for (const m of text.matchAll(/[^\n]*(?:\n|$)/g)) {
    const row = m[0].replace(/\r?\n$/, "").trimEnd();
    if (row === "[\u72B6\u6001\u680F]") open = m.index;
    else if (row === "[/\u72B6\u6001\u680F]" && open !== void 0) {
      const end = m.index + m[0].length;
      matches.push({ start: open, end, raw: text.slice(open, end) });
      open = void 0;
    }
  }
  return matches;
}
function hasCompleteStatusSchemaLead(text, expected) {
  const first = scanPanels(text.trimStart())[0];
  if (!first || first.start !== 0) return false;
  const fields = panel(first.raw);
  return Boolean(fields && fields.length === expected.length && fields.every((f, i) => f.name === expected[i] && f.value));
}
function sameNames(a, b) {
  return a.length === b.length && a.every((f, i) => f.name === b[i].name);
}
function valuesAgree(a, b) {
  return a === b || a.startsWith(b) && /^\s+[（(]/.test(a.slice(b.length));
}
function balancedBrackets(body) {
  let open = 0;
  for (const c of body) {
    if (c === "[") open++;
    if (c === "]") {
      if (--open < 0) return false;
    }
  }
  return open === 0;
}
function positiveRehearsalDispatch(line) {
  const clause = /^(?:好(?:的)?[，,]\s*)?(?:(?:现在|接下来|准备|开始|立即|马上|直接|连续)\s*)+(?:调用|执行)\s*(?:[一二两三四五六七八九十\d]+次\s*)?(?:`append_chunk`|append_chunk)(?:\s*工具)?(?:\s*[一二两三四五六七八九十\d]+次(?:连续)?(?:发完|发送完毕|执行|调用)?)?/i.exec(line);
  if (!clause) return false;
  const rest = line.slice(clause[0].length).trim();
  if (!rest || /^(?:(?:即可|发完|发送完毕)\s*)?[。.!！]?$/.test(rest)) return true;
  return /^[，,；;。.!！]\s*(?:(?:绝不|不)(?:再)?把(?:草稿|思考过程|排版检查)(?:放进|写入|混入)\s*(?:`content`|content|正文|输出)|把(?:草稿|思考过程|排版检查)(?:留在|保留在)\s*(?:草稿|思考|推理))(?:[。.!！])?$/i.test(rest);
}
function recoverRehearsedCustomReply(text, isInstructional, isExample, expectedFields, names, plannedProvenance = false, trustedScheduledReview = false) {
  if (!text.includes("[\u72B6\u6001\u680F]") || !text.includes("[/\u72B6\u6001\u680F]")) return void 0;
  const literals = chatLiteralRegions(maskFaceBackticks(text));
  const matches = scanPanels(text);
  const last = matches.at(-1);
  if (!last || last.start === 0 || literals.some((r) => r.start <= last.start && last.start < r.end)) return void 0;
  const display = chatDisplayRegions(text, literals).find((r) => r.start === last.start);
  if (!display?.closed || display.tag !== "\u72B6\u6001\u680F") return void 0;
  const fields = panel(last.raw);
  if (!fields || fields.some((f) => !f.value)) return void 0;
  const prefix = text.slice(0, last.start);
  const body = text.slice(last.end).trim();
  if (!body || /\[\/?状态栏\]|\bappend_chunk\b|<\/?chat_output_format>/i.test(body) || !balancedBrackets(body) || literals.some((r) => r.start >= last.end && !r.closed)) return void 0;
  const lead = body.split(/\r?\n/, 1)[0];
  if (/^[>`~<]/.test(lead) || lead.startsWith("[") && !/^\[(?:引用|表情包|照片|图片|语音)[:：]/.test(lead)) return void 0;
  if (/^[”’」』"']$/.test(body.split(/\r?\n/).at(-1)?.trim() || "")) return void 0;
  const speech = [...new Set(body.split(/\r?\n/).map((row) => row.trim()).filter((row) => row.length >= 4 && !/^[\[<>`~]/.test(row)))];
  if (matches.some((m) => {
    if (m.end > last.start || literals.some((r) => r.start <= m.start && m.start < r.end)) return false;
    const previous = panel(m.raw);
    return previous && sameNames(previous, fields) && previous.every((f, i) => fields[i].value === f.value) && text.slice(m.end, last.start).trimStart().startsWith(body);
  })) return void 0;
  const excluded = literals.filter((r) => r.kind === "fence" || r.kind === "html");
  const readRows = (until) => {
    let region = 0;
    const rows = [];
    for (const m of text.slice(0, until).matchAll(/[^\n]+/g)) {
      const at = m.index;
      while (region < excluded.length && excluded[region].end <= at) region++;
      if (excluded[region] && excluded[region].start <= at) continue;
      if (!/^(?: {4}| {0,3}\t|\s*>)/.test(m[0])) rows.push(m[0].trim());
    }
    return rows;
  };
  const allRows = readRows(last.start);
  if (allRows.some(isInstructional)) return void 0;
  const negativeTransition = (row) => /(?:^|[。！？.!?；;]\s*)(?:(?:不(?:要|必|能|应)|无需|请勿|切勿|禁止)\s*(?:再?\s*)?(?:调用|发送|执行|发出|输出|把.{0,25}发)|(?:以下|下面|本段|本次|这(?:段|些|份)).{0,24}(?:请勿|不要|不必|不是正式回复)|(?:do not|don't|no need to|never)\s+(?:send|call|invoke|execute|output)|(?:这(?:是|段|只是)|本段).{0,24}(?:不是正式回复|不要当作消息)|(?:this is|only)\s+(?:a\s+)?(?:test|example|tutorial|exercise))/i.test(row);
  const lastReview = allRows.at(-1) || "";
  if (allRows.slice(-3).some(negativeTransition) || isExample(lastReview)) return void 0;
  const agrees = (candidate) => sameNames(candidate, fields) && candidate.every((f) => f.value) && candidate.filter((f, i) => valuesAgree(f.value, fields[i].value)).length >= 2;
  const plainFence = (r) => r.kind === "fence" && r.closed && /^(?:|text|txt|plaintext|md|markdown)$/i.test(r.info || "");
  const populatedBefore = (until, rows) => {
    const rawRows = rows.map((row) => field(row.replace(/^[-*+]\s+/, "")));
    return rawRows.some((_, i) => {
      const block = rawRows.slice(i, i + fields.length);
      return block.length === fields.length && block.every(Boolean) && agrees(block);
    }) || matches.some((m) => m.end <= until && !literals.some((r) => r.start <= m.start && m.start < r.end && !plainFence(r)) && agrees(panel(m.raw) || []));
  };
  const protocolAudit = (rows) => {
    const review = rows.join("\n");
    return /<chat_output_format>/i.test(review) && /\bappend_chunk\b/i.test(review);
  };
  const transitionSafe = (since) => {
    const rows = text.slice(since, last.start).split(/\r?\n/).map((row) => row.trim()).filter(Boolean);
    return !rows.some((row) => /^[>“‘「『"'`~]/.test(row) || /^\[\/?状态栏\]/.test(row) || isInstructional(row) || isExample(row) || negativeTransition(row));
  };
  if (trustedScheduledReview) {
    const normalized = (value) => value.replace(/\r\n/g, "\n").trim();
    const literalValue = (r) => normalized(text.slice(r.start, r.end).split(/\r?\n/).slice(1, -1).join("\n"));
    const topLevelFence = (r) => plainFence(r) && !literals.some((outer) => outer !== r && outer.start < r.start && r.end <= outer.end);
    const exactPanels = literals.filter((r) => topLevelFence(r) && r.end <= last.start && literalValue(r) === normalized(last.raw));
    const exactDialogue = literals.filter((r) => topLevelFence(r) && r.end <= last.start && literalValue(r) === normalized(body));
    const pairedRehearsal = exactPanels.some((p) => exactDialogue.some((d) => p.end < d.start));
    const earlyRows = [...prefix.matchAll(/^[^\n]+/gm)].filter((m) => {
      const row = m[0], at = m.index + Math.max(0, row.search(/\S/));
      return !/^(?: {4}| {0,3}\t|\s*[>“‘「『"'`~])/.test(row) && !literals.some((r) => r.start <= at && at < r.end);
    }).map((m) => m[0].trim()).filter(Boolean).slice(0, 12);
    const liveClock = earlyRows.some((row) => /^(?:当前|本轮|本次).{0,24}(?:叙事时间.{0,16}(?:显示|展示)时间|(?:显示|展示)时间.{0,16}叙事时间)/.test(row) && /\d{4}(?:年\d{1,2}月\d{1,2}日|[-/]\d{1,2}[-/]\d{1,2})\s*\d{1,2}[:：]\d{2}/.test(row));
    const taskLabel = earlyRows.some((row) => /^(?:(?:本轮|本次|当前|现在)(?:是|为|[:：])?\s*)?(?:角色)?主动联系任务[。.!！]?$/u.test(row));
    const baseline = earlyRows.some((row) => /^(?:距离|上一轮|上次).{0,15}计时基准(?:消息)?/.test(row) && /\d{1,2}[:：]\d{2}/.test(row));
    const physicalLead = prefix.trimEnd();
    const dispatchStart = physicalLead.lastIndexOf("\n") + 1;
    const dispatchRow = physicalLead.slice(dispatchStart);
    const dispatchAt = dispatchStart + Math.max(0, dispatchRow.search(/\S/));
    const dispatch = !/^(?: {4}| {0,3}\t|\s*>)/.test(dispatchRow) && !literals.some((r) => r.start <= dispatchAt && dispatchAt < r.end) && positiveRehearsalDispatch(dispatchRow.trim());
    const auditedOutside = allRows.some((row) => /(?:字数|字符数|字符长度|character\s+counts?).{0,100}\d|\d+\s*(?:个?(?:字|字符)|chars?|characters?)/i.test(row));
    const schemaMatches = !expectedFields || expectedFields.length === fields.length && fields.every((f, i) => f.name === expectedFields[i]);
    if (pairedRehearsal && liveClock && taskLabel && baseline && dispatch && auditedOutside && schemaMatches) {
      return { prefix, suffix: text.slice(last.start).trim() };
    }
  }
  if (speech.length < 2) return void 0;
  const templates = literals.filter((r) => plainFence(r) && r.end <= last.start).filter((r) => {
    const parsed = panel(text.slice(r.start, r.end).split(/\r?\n/).slice(1, -1).join("\n"));
    return parsed && sameNames(parsed, fields) && parsed.every((f) => !f.value);
  });
  const template = templates.at(-1);
  if (template) {
    if (matches.some((m) => m.start >= templates[0].end && m.start < last.start && !literals.some((r) => r.start <= m.start && m.start < r.end))) return void 0;
    if (!transitionSafe(template.end)) return void 0;
    const rows = readRows(template.start);
    const earlier = new Set(rows);
    const echo = speech.filter((row) => earlier.has(row)).length >= Math.max(2, Math.ceil(speech.length / 2));
    const audited = new Set(rows.flatMap((row) => {
      const m = /^\d+[.、)]\s*`(.+?)`\s*[（(]\s*(?:约|~)?\s*(\d+)\s*(?:个?(?:字|字符)|chars?|characters?)[^）)\r\n]*[）)]\s*$/i.exec(row);
      if (!m || !speech.includes(m[1])) return [];
      const length = Array.from(m[1]).length;
      return Math.abs(Number(m[2]) - length) <= Math.max(4, Math.ceil(length * 0.2)) ? [m[1]] : [];
    }));
    if (populatedBefore(template.start, rows) && echo && (protocolAudit(allRows) || audited.size >= 2))
      return { prefix, suffix: text.slice(last.start).trim() };
  }
  if (!expectedFields || expectedFields.length !== fields.length || !fields.every((f, i) => f.name === expectedFields[i])) return void 0;
  const list = allRows.filter((r) => /^(?:[-*+]\s+|\d+[.、)]\s+)/.test(r));
  if (list.length < 3) return void 0;
  if (/^[>“‘「『"'`~]/.test(lastReview)) return void 0;
  const fieldList = allRows.findIndex((row) => {
    if (!/^(?:[-*+]\s+|\d+[.、)]\s+)/.test(row)) return false;
    let at = 0;
    if (!/状态栏|status\s*(?:bar|panel)/i.test(row)) return false;
    return fields.every((f) => {
      const next = row.indexOf(f.name, at);
      if (next < 0) return false;
      at = next + f.name.length;
      return true;
    });
  });
  const formatRows = list.filter((row) => /聊天消息|正文|时间戳|空行|表情包|\b(?:messages?|timestamps?|bubbles?|stickers?)\b/i.test(row));
  const roleName = names?.characterName?.trim(), userName = names?.userName?.trim();
  const first = allRows[0] || "";
  const actualParticipants = Boolean(roleName && userName && roleName !== userName && !roleName.includes(userName) && !userName.includes(roleName) && first.includes(roleName) && first.includes(userName));
  const recap = fieldList >= 0 && allRows.slice(0, fieldList).filter((row) => /^\d+[.、)]\s+/.test(row)).length >= 2;
  const priorPanel = matches.filter((m) => m.end <= last.start && !literals.some((r) => r.start <= m.start && m.start < r.end && !plainFence(r)) && agrees(panel(m.raw) || [])).at(-1);
  const countsAfterPanel = priorPanel && /\d+\s*(?:个?(?:字|字符)|chars?|characters?)/i.test(text.slice(priorPanel.end, last.start));
  if (actualParticipants && recap && formatRows.length >= 2 && matches.length === 1 || plannedProvenance && priorPanel && protocolAudit(allRows) && countsAfterPanel)
    return { prefix, suffix: text.slice(last.start).trim() };
  return void 0;
}

// lib/chat-reply-filter.ts
var headers = [
  "thinking process:",
  "reasoning process:",
  "\u6309\u7167\u6307\u793A\u5148\u5206\u6790\u5F53\u524D\u8BED\u5883\u548C\u89D2\u8272\u72B6\u6001:",
  "\u6309\u6307\u793A\u5148\u5206\u6790\u5F53\u524D\u8BED\u5883\u548C\u89D2\u8272\u72B6\u6001:",
  "\u5148\u5206\u6790\u5F53\u524D\u8BED\u5883\u548C\u89D2\u8272\u72B6\u6001:",
  "\u5206\u6790\u5F53\u524D\u8BED\u5883\u548C\u89D2\u8272\u72B6\u6001:"
];
var ambiguousHeaders = ["\u601D\u8003\u8FC7\u7A0B:", "\u63A8\u7406\u8FC7\u7A0B:", "\u5206\u6790\u8FC7\u7A0B:", "\u5148\u5206\u6790\u5F53\u524D\u8BED\u5883:", "\u5206\u6790\u5F53\u524D\u8BED\u5883:"];
var planningSignal = /append_chunk|核对状态栏字段|构思聊天正文|检查输出格式|注意输出格式要求|检查字符长度/i;
function normalizedPrefix(text) {
  return text.trimStart().replace(/^[（(]\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}[)）]\s*/, "").replace(/[*#]/g, "").trimStart().replace(/\s+/g, " ").replace(/^thought\s+/i, "").replace(/ ?[：:]/g, ":").trimEnd().toLowerCase();
}
var transcriptOpenings = ["\u8003\u8651\u5F53\u524D\u4E0A\u4E0B\u6587\u548C\u89D2\u8272\u72B6\u6001:", "\u67E5\u4E00\u4E0B\u5F53\u524D\u65F6\u95F4\u548C\u4E0A\u4E0B\u6587\u3002"];
var clockOpening = "\u8F6F\u4EF6\u663E\u793A\u5F53\u524D\u65F6\u95F4";
var taskDeclaration = /(?:^|[。；;，,\s])当前任务是\s*[:：]?\s*【角色主动联系任务】/;
var checklistHeading = /^\s*(?:(?:#{1,6}|[-*]|\d+[.、)])\s+|\*{1,2})?(?:检查(?:所有)?(?:规则|约束|输出格式)|核对状态栏字段|要严格遵守输出格式|注意状态栏规则)\s*[:：]/;
var compositionHeading = /^\s*(?:#{1,6}\s+|\*{1,2})?(?:组织聊天消息正文|来构思(?:状态栏内容|聊天正文气泡)|核对状态栏字数与格式|精确计算字符数)\s*[:：（(]/;
var clockChecklist = /^需要注意的(?:规则|约束|输出格式)\s*[:：]/;
var clockComposition = /^来构思具体聊天内容\s*[:：（(]/;
var chunkCount = /^(?:现在)?(?:数一下|计算|核对)(?:上面|前面|第)?\s*chunk\s*\d+\s*的(?:字数|字符数)[。！.!：:]?$/i;
var replyLabel = /^(?:\*{1,2})?(?:最终回复|正式回复|最终回答|正式回答|最终输出|final (?:answer|response))\s*[:：](?:\*{1,2})?$/i;
var clockAppend = /^(?:现在(?:开始)?|接下来(?:开始)?|开始)(?:连续)?(?:调用|执行)\s*[\x60'"]?append_chunk[\x60'"]?(?:\s*工具)?[。.!！:：]?$/i;
var beginAppend = /^(?:开始|现在|接下来)(?:调用|执行)\s*[\x60'"]?append_chunk[\x60'"]?(?:\s*工具)?[。.!！:：]?$/i;
var executeAppend = /^execute\s+[\x60'"]?append_chunk[\x60'"]?\s+calls?\s+now[.!:]?$/i;
var describeAppend = /^(?:让我们\s*连续(?:发出|执行|调用)\s*[一二两三四五六七八九十\d]+(?:个|次)\s*[\x60'"]?append_chunk[\x60'"]?\s*(?:调用)?[。.!！]?|let['’]s\s+call\s+[\x60'"]?append_chunk[\x60'"]?\s+(?:once|twice|(?:\d+|three|four|five)\s+times)(?:\s+sequentially)?(?:\s+in this response)?(?:\s+without waiting)?[.!]?)$/i;
var sequencedAppend = /^(?:let['’]s\s+(?:call|invoke|execute)\s+[\x60'"]?append_chunk[\x60'"]?\s+(?:sequentially(?:\s+in this response)?|for\s+chunk\s+\d+(?:\s+and\s+chunk\s+\d+)+)(?:\s+(?:right now|now|without waiting))?[.!]?)$/i;
function openingKind(prefix, recover) {
  if (recover && prefix.startsWith(clockOpening)) return "clock";
  if (headers.some((header) => prefix.startsWith(header))) return "explicit";
  if (ambiguousHeaders.some((header) => prefix.startsWith(header))) return "ambiguous";
  if (transcriptOpenings.some((header) => prefix.startsWith(header))) return "transcript";
  return null;
}
function afterStatus(suffix, mode) {
  const custom = /^\[状态栏\]((?:(?!\[\/?状态栏\])[\s\S])+?)\[\/状态栏\]/.exec(suffix);
  if (mode === "off") return !custom && !/^\[(?:好感度|占有欲|焦虑值|内心)[：:\]]/.test(suffix) ? suffix : null;
  if (mode !== "native" && custom?.[1].trim()) return suffix.slice(custom[0].length);
  if (mode === "custom") return null;
  const native = /^(?:\[(?:好感度|占有欲|焦虑值)\s*[:：]\s*\d{1,3}\s*\][ \t]*){3}\s*\[内心\]([\s\S]*?)\[\/内心\]/.exec(suffix);
  if (!native?.[1].trim() || new Set(native[0].match(/好感度(?=\s*[:：])|占有欲(?=\s*[:：])|焦虑值(?=\s*[:：])/g)).size !== 3) return null;
  return suffix.slice(native[0].length);
}
function matchesStatusContract(suffix, mode, visible = false) {
  const body = afterStatus(suffix, mode);
  return body !== null && (visible ? hasVisibleLead(body) : !!body.trim());
}
function hasVisibleLead(body) {
  for (const line of body.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (/^(?: {4}| {0,3}\t)/.test(line)) return false;
    const trimmed = line.trimStart();
    const lead = trimmed.replace(/^\[引用[:：][^\]\n]+\]\s*/, "");
    if (!lead) continue;
    if (/^\[(?:表情包|照片|图片|语音)[:：][^\]\n]+\]/.test(lead)) return true;
    return !/^[\[<>`~]/.test(lead);
  }
  return false;
}
function matchesGroupReply(text, speakers, visible = false) {
  const roster = new Set(speakers);
  const blocks = [...text.matchAll(/^\[([^\]\n]{1,32})\]:/gm)];
  return blocks.length > 0 && blocks[0].index === 0 && blocks.every((block, i) => {
    if (!roster.has(block[1].trim())) return false;
    const body = text.slice(block.index + block[0].length, blocks[i + 1]?.index).trim();
    if (/^\[(?:状态栏|内心|好感度[:：]|占有欲[:：]|焦虑值[:：])/.test(body)) {
      return matchesStatusContract(body, void 0, visible);
    }
    return visible ? hasVisibleLead(body) : Boolean(body);
  });
}
function planningHeading(line) {
  return line.trim().replace(/^(?:#{1,6}|[-*]|\d+[.、)])\s*/, "").replace(/[【】*]/g, "");
}
var ruleHeading = /^(?:(?:先|再|逐项)?(?:检查|核对|确认|遵循|梳理).{0,10}(?:输出格式|格式要求|状态栏字段|输出规则)|(?:需要注意的|注意)(?:规则|格式))\s*[:：]$/;
var composeHeading = /^(?:(?:先|再|来|现在|开始)?(?:构思|组织|拟定|草拟|设计|规划).{0,8}(?:正文|聊天内容|状态栏内容|消息|回复|气泡)(?:草稿|内容|措辞)?|(?:回复|正文|消息)草稿)\s*[:：（(]/;
var auditLine = /(?:数一下|计(?:算|数)|核对|统计|检查).{0,22}(?:字数|字符数|字符长度)|(?:字数|字符数|字符长度)\s*[:：=]\s*\d+|^\d+[.、)]\s*.{1,70}(?:\d+|[一二三四五六七八九十]+)\s*(?:个字|字符)/i;
var observedTime = /^(?:.{0,12})?(?:系统|当前|本轮|当地).{0,5}时间\s*[:：为是]\s*(?:\d|[零〇一二三四五六七八九十]+[年月点时]|(?:今[天晚晨]|昨[天晚]|[早晚]上|[上中下]午|凌晨))/;
var leadingClock = /^(?:现(?:在)?|当前(?:系统)?|本轮(?:系统)?|系统|当地|软件显示当前)时间\s*[:：为是]\s*\d/;
var datedClock = /\d{4}(?:年\d{1,2}月\d{1,2}日|[-/]\d{1,2}[-/]\d{1,2})\s*\d{1,2}[:：]\d{2}/;
function hasPlannedTaskProvenance(text) {
  const firstPanel = text.search(/^\[状态栏\]\s*$/m);
  const prefix = firstPanel < 0 ? text : text.slice(0, firstPanel);
  const literals = chatLiteralRegions(maskFaceBackticks(prefix));
  const rows = [...prefix.matchAll(/[^\n]+/g)].filter((m) => !literals.some((r) => r.start <= m.index && m.index < r.end)).map((m) => planningHeading(m[0]));
  return rows.some((row) => /叙事时间.{0,10}显示时间|显示时间.{0,10}叙事时间/.test(row)) && rows.some((row) => /^["“]?(?:本次|本轮).{0,32}(?:叙事时间|显示时间).{0,16}[:：]/.test(row) && datedClock.test(row)) && rows.some((row) => /^(?:原定|此前).{0,34}(?:约定|时间).{0,36}[:：]/.test(row) && datedClock.test(row));
}
var priorTurnHeading = /^(?:上一(?:轮|条(?:消息)?)|(?:对方|用户|角色)(?:最后|最近|刚才|本轮)?(?:几条)?(?:消息|回复|发言)).{0,120}[:：]$/;
var messageTime = /^(?:.{0,8})?(?:对方|用户|角色|上[一条轮]|最后).{0,10}消息时间\s*[:：为是]\s*(?:\d|[零〇一二三四五六七八九十]+[年月点时]|(?:今[天晚晨]|昨[天晚]|[早晚]上|[上中下]午|凌晨))/;
var messageTimeList = /^(?:对方|用户|角色|上[一条轮]|最后).{0,10}消息时间\s*[:：]$/;
var timeEntry = /(?:^|[^\d])(?:[01]?\d|2[0-3])(?:[:：][0-5]\d(?!\d)|时[0-5]?\d分)/;
var currentTask = /^(?:.{0,8})?(?:本轮|当前)(?:的)?(?:任务|目标)\s*(?:是|为|[:：])\s*.{0,24}(?:生成|回复|回应|主动联系|继续对话)/;
var numberedChunk = /^chunk\s+(\d+)(?:\s*[（(][^）)\r\n]{1,32}[）)])?\s*[:：]$/i;
function rehearsalDispatch(line) {
  const clause = line.trim().replace(/[。.!！:：]$/, "").split(/[。！？!?]/).pop()?.trim() || "";
  return /^(?:(?:立即|马上|现在|接下来|开始|连续)\s*)*(?:调用|执行)\s*[`'"]?append_chunk[`'"]?(?:\s*工具)?$/i.test(clause) || sequencedAppend.test(line);
}
function userInstructionalWrapper(heading) {
  return /^(?:以下|下面|这里|这是|这段|我).{0,40}(?:错误日志|调试记录|聊天备份|原始日志|排查日志|运行日志|历史回复|原始回复).{0,35}(?:请看|给你|解释|供你|复制|原样|留档|核对|如下|[：:])/.test(heading) || /^你(?:可以|只需|需要|应该|应当|先).{0,60}(?:格式|模板|示例|例子|接口|代码|步骤).{0,35}(?:保存|复制|照着|照做|使用|填写|执行|尝试)/.test(heading) || /^(?:这是|以下|下面).{0,30}(?:给你|供你).{0,35}(?:格式|模板|示例|例子|样例|教程)/.test(heading) || /^(?:这(?:一)?段|以下(?:内容)?|下面(?:内容)?)(?:(?:仅|只)(?:是|作)|是|为|属于).{0,20}(?:教程|教学|演示|示例|插件日志|原始日志|引用原文)(?=[。，,；;：:！？!?\s]|$)/.test(heading) || /^(?:以下|下面)(?:的)?(?:原始内容|原文|日志|原始回复)(?:请你|供你)(?:逐段|逐条)?(?:核对|检查|阅读|参考)/.test(heading);
}
var roleTask = /^(?:本轮|当前)(?:的)?任务\s*(?:是|为|[:：])\s*角色主动联系任务/;
var currentClock = /^(?:时间|(?:本轮|当前|系统|当地)(?:系统)?时间|(?:current|local|system)\s+time)\s*[:：]\s*\d/i;
var elapsedClock = /^(?:time\s+since\s+(?:the\s+)?(?:baseline|last)\s+message|距离(?:计时)?基准消息)[^:：\n]*(?:\([^\n]*?\))?\s*[:：]\s*\d/i;
var splitRules = /^(?:硬规则|(?:检查|核对).{0,10}(?:状态栏要求|正文分条))\s*[:：]$|^(?:let['’]s\s+)?(?:carefully\s+|double\s+)?(?:check|verify|review)\s+(?:all\s+)?(?:constraints|rules|(?:the\s+)?contract)\b/i;
var splitAudit = /\b(?:(?:check|measure|count|calculate|verify)\b.{0,30}\b(?:chunk\s+(?:sizes?|lengths?)|characters?|character\s+counts?))\b/i;
var metaReviewOpening = /^(?:(?:重新|先|再)?(?:重看|回看|检查|核对|审阅|梳理)(?:当前|本轮|之前的?)?(?:指令|上下文|历史(?:记录)?)(?:和|与|及)?(?:指令|上下文|历史(?:记录)?)?|(?:i see[.!]\s*)?(?:look(?:\s+closely)?(?:\s+at)?|review|check|reread)\s+(?:the\s+)?(?:history|context|instructions))\s*[:：.!。]?$/i;
function turnCues(line) {
  const lead = line.split(/[。！？!?;；]/, 1)[0];
  return (observedTime.test(lead) || leadingClock.test(lead) ? 1 : 0) | (messageTime.test(lead) ? 2 : 0) | (currentTask.test(lead) ? 4 : 0);
}
var teachingOpening = /教程|文档|教学|演示|示例|样例|范例|举个例|格式说明|接口说明|说明书|代码评审|写作练习|供.{0,5}参考|^你.{0,8}问.{0,22}(?:怎么|如何|怎样|流程|做法|步骤)|^(?:引用|[>「“])|\b(?:example|documentation|tutorial)\b/i;
var directTeaching = /^(?:(?:下面|接下来|现在)?\s*(?:我)?(?:给你|为你|向你).{0,60}(?:教程|演示|接口说明|用法)|你(?:刚才|之前)?(?:问|想看|想要|想知道).{0,60}(?:怎么|如何|教程|演示|接口说明|用法))/;
function echoesDraftedAnswer(suffix, drafts) {
  const normalize = (s) => s.trim().replace(/\s+/g, " ");
  const status = /(?:^|^\[[^\]\n]{1,32}\]:\s*)(\[状态栏\][\s\S]*?\[\/状态栏\]|(?:\[(?:好感度|占有欲|焦虑值)\s*[:：]\s*\d{1,3}\]\s*){3}\[内心\][\s\S]*?\[\/内心\])/.exec(suffix);
  if (!status) return false;
  const panel2 = normalize(status[1]);
  const readLines = (s) => s.split(/\r?\n/).map(normalize);
  const dialogue = new Set(readLines(suffix.slice(status[0].length)).filter((line) => !line.startsWith("[") && line.length >= 4));
  return drafts.some((draft) => {
    if (!normalize(draft).includes(panel2)) return false;
    return readLines(draft).some((line) => dialogue.has(line));
  });
}
function echoesNumberedChunks(suffix, text, starts, before) {
  const status = /^\[状态栏\]((?:(?!\[\/?状态栏\])[\s\S])+?)\[\/状态栏\]/.exec(suffix);
  if (!status) return false;
  const rows = status[1].trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const values = rows.filter((line) => /^[^=：:\n]+\s*[=：:]\s*\S+/.test(line));
  if (values.length < 2 || rows.some((line) => /^[^=：:\n]+\s*[=：:]\s*$/.test(line))) return false;
  const body = suffix.slice(status[0].length);
  const dialogue = new Set(body.trim().split(/\r?\n/).map((s) => s.trim()).filter((s) => /^[^\[<>`~]/.test(s) && s.length >= 4));
  if (dialogue.size < 2) return false;
  const unfold = (s) => s.replace(/\\r\\n|\\n|\r\n/g, "\n");
  const normalize = (s) => unfold(s).trim().replace(/\s+/g, " ");
  const chunks = starts.filter((c) => c.start < before);
  const content = (i) => unfold(text.slice(chunks[i].end, chunks[i + 1]?.start ?? before));
  const fields = ["[\u72B6\u6001\u680F]", ...rows, "[/\u72B6\u6001\u680F]"];
  const panelMatches = (s) => {
    let at = 0;
    for (const field2 of fields) {
      let matched = false;
      for (let next = s.indexOf(field2, at); next >= 0; next = s.indexOf(field2, next + field2.length)) {
        const preceding = s.slice(Math.max(s.lastIndexOf("\n", next - 1) + 1, 0), next);
        const following = s.slice(next + field2.length);
        if (/^[ \t\x60"']*$/.test(preceding) && /^(?:[ \t]*(?:\n|$)|[\x60"']+(?=[ \t]*(?:\(|\n|$)))/.test(following)) {
          at = next + field2.length;
          matched = true;
          break;
        }
      }
      if (!matched) return false;
    }
    return true;
  };
  const chat = normalize(body);
  return chunks.some((c, i) => panelMatches(content(i)) && chunks.some((d, j) => j > i && d.id > c.id && normalize(content(j)).includes(chat)));
}
function echoesCountedRehearsal(suffix, prefix) {
  const panel2 = /^\[状态栏\]((?:(?!\[\/?状态栏\])[\s\S])+?)\[\/状态栏\]/.exec(suffix);
  if (!panel2) return false;
  const fields = panel2[1].trim().split(/\r?\n/).map((row) => row.trim()).filter(Boolean);
  const fieldName = (row) => /^([^=：:\n]+?)\s*[=：:]\s*\S/.exec(row)?.[1].trim();
  const names = fields.map(fieldName);
  if (fields.length < 4 || names.some((name) => !name) || new Set(names).size !== fields.length) return false;
  const body = suffix.slice(panel2[0].length).trim().split(/\r?\n/).map((row) => row.trim()).filter(Boolean);
  if (body.length < 2 || !hasVisibleLead(body.join("\n"))) return false;
  const literal = chatLiteralRegions(maskFaceBackticks(prefix)).filter((r) => r.kind === "fence" || r.kind === "html");
  const rows = [...prefix.matchAll(/[^\n]*\n|[^\n]+$/g)].map((m) => literal.some((r) => r.start <= m.index && m.index < r.end) ? "" : m[0].replace(/\r?\n$/, ""));
  const quoted = (line) => {
    const match = /^\s*(?:(\d+)[.、)]\s*)?`(.+)`(?:\s*[（(]\s*(?:约)?\d+\s*(?:个)?(?:字|字符)?\s*[）)])?\s*$/.exec(line);
    return match ? { number: match[1] ? Number(match[1]) : null, value: match[2], count: /[（(]\s*(?:约)?\d+\s*(?:个)?(?:字|字符)\s*[）)]\s*$/.test(line) } : null;
  };
  const smallRevision = (a, b) => {
    if (Math.min(a.length, b.length) < 24 || Math.max(a.length, b.length) > 2048) return false;
    const allowed = Math.min(24, Math.floor(Math.max(a.length, b.length) * 0.15));
    if (Math.abs(a.length - b.length) > allowed) return false;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      let min = i;
      for (let j = 1; j <= b.length; j++) {
        next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + Number(a[i - 1] !== b[j - 1]));
        min = Math.min(min, next[j]);
      }
      if (min > allowed) return false;
      prev = next;
    }
    return prev[b.length] <= allowed;
  };
  for (let i = 0; i < rows.length; i++) {
    if (quoted(rows[i])?.value !== "[\u72B6\u6001\u680F]") continue;
    const audited = rows.slice(i + 1, i + 1 + fields.length).map(quoted);
    if (quoted(rows[i + 1 + fields.length] || "")?.value !== "[/\u72B6\u6001\u680F]" || audited.length !== fields.length) continue;
    let changed = 0;
    if (!audited.every((row, j) => row && row.number === null && fieldName(row.value) === names[j] && (row.value === fields[j] || ++changed === 1 && smallRevision(row.value, fields[j])))) continue;
    for (let k = i + fields.length + 2; k <= rows.length - body.length; k++) {
      const list = rows.slice(k, k + body.length).map(quoted);
      if (list.every((row, j) => row?.number === j + 1 && row.value === body[j]) && list.filter((row) => row?.count).length >= Math.ceil(body.length / 2)) return true;
    }
  }
  return false;
}
function finalReply(text, kind, statusMode, groupSpeakers, trustedScheduledReview = false) {
  const transcript = kind === "transcript" || kind === "clock" || kind === "structural";
  const expandedGrammar = kind === "clock" || kind === "structural" || !!groupSpeakers;
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) || [];
  let offset = 0;
  let sawTask = kind !== "clock" || !!groupSpeakers;
  const candidates = [];
  const fencedDrafts = [];
  const structural = kind === "structural";
  const firstHeading = text.trimStart().split(/\r?\n/, 1)[0];
  const canUseNumbered = structural && !groupSpeakers && statusMode === "custom" && (metaReviewOpening.test(firstHeading) || openingKind(normalizedPrefix(firstHeading), true) !== null);
  const canUseExactRehearsal = structural && !groupSpeakers && statusMode === "custom" && leadingClock.test(firstHeading) && datedClock.test(firstHeading);
  const canUseTaskRehearsal = trustedScheduledReview && structural && !groupSpeakers && statusMode === "custom" && hasPlannedTaskProvenance(text);
  const literals = chatLiteralRegions((canUseNumbered || canUseExactRehearsal || canUseTaskRehearsal) && text.split(/\r?\n/).some((line) => numberedChunk.test(line.trim())) ? maskFaceBackticks(text) : text);
  const rehearsals = [];
  let rehearsalLabel;
  let recapRows = null, sawRecap = false, sawTeachingIntro = false, sawDirectTeaching = false, legacyTeachingBlocked = false;
  const normalizeRehearsal = (s) => s.replace(/\r\n/g, "\n").trim();
  const exactRehearsal = (suffix, before) => {
    const panel2 = /^\[状态栏\]((?:(?!\[\/?状态栏\])[\s\S])+?)\[\/状态栏\]/.exec(suffix);
    if (!panel2) return false;
    const fields = panel2[1].trim().split(/\r?\n/).filter((row) => row.trim());
    if (fields.length < 2 || fields.some((row) => !/^[^=：:\n]+[=：:]\s*\S/.test(row))) return false;
    const body = suffix.slice(panel2[0].length);
    if (!hasVisibleLead(body)) return false;
    const first = normalizeRehearsal(panel2[0]), second = normalizeRehearsal(body);
    return rehearsals.some((a, i) => a.end <= before && a.content === first && rehearsals.slice(i + 1).some((b) => b.id > a.id && b.end <= before && b.content === second));
  };
  const chunkStarts = [];
  let sawRoleTask = false, sawCurrentClock = false, sawElapsedClock = false, sawSplitRules = false, sawSplitAudit = false;
  let literalIndex = 0;
  let sawChecklist = false;
  let sawComposition = false;
  let timedRows = null;
  let contextCues = 0, sawAudit = false, sawDraftFence = false;
  const corroborated = () => {
    if (!contextCues) return false;
    return !groupSpeakers && statusMode === "off" ? sawAudit && sawDraftFence : sawAudit || sawDraftFence;
  };
  if (structural && teachingOpening.test(text.trimStart().slice(0, 160).split(/\r?\n/, 1)[0])) return { sawDraftStructure: false };
  for (const line of lines) {
    const start = offset;
    offset += line.length;
    const trimmed = line.trim();
    while (literalIndex < literals.length && literals[literalIndex].end <= start) literalIndex++;
    const first = start + Math.max(0, line.search(/\S/));
    const literal = literals[literalIndex];
    if (literal && literal.start <= first && first < literal.end) {
      timedRows = null;
      if (literal.kind === "fence" && literal.start === start && literal.closed && /^(?:text|txt|plaintext|md|markdown)?$/i.test(literal.info || "")) {
        if (sawComposition) {
          sawDraftFence = true;
          if (structural) fencedDrafts.push(literal);
        }
        if ((canUseNumbered || canUseExactRehearsal || canUseTaskRehearsal) && rehearsalLabel && !text.slice(rehearsalLabel.end, start).trim()) {
          const fenceLines = text.slice(literal.start, literal.end).split(/\r?\n/);
          rehearsals.push({ id: rehearsalLabel.id, content: normalizeRehearsal(fenceLines.slice(1, -1).join("\n")), end: literal.end });
        }
        rehearsalLabel = void 0;
      }
      continue;
    }
    if (/^(?: {4}| {0,3}\t|\s*>)/.test(line)) {
      timedRows = null;
      continue;
    }
    let outside = "", pos = start;
    for (let i = literalIndex; i < literals.length && literals[i].start < offset; i++) {
      const span = literals[i];
      if (span.end <= pos) continue;
      outside += text.slice(pos, Math.max(pos, span.start)) + " ";
      pos = Math.min(offset, span.end);
    }
    outside += text.slice(pos, offset);
    const heading = planningHeading(outside);
    if (structural) {
      if (!sawChecklist && !sawComposition && !contextCues && !(canUseNumbered && sawCurrentClock && (sawRoleTask || sawElapsedClock)) && teachingOpening.test(heading.slice(0, 160))) {
        if (!canUseTaskRehearsal) return { sawDraftStructure: false };
        legacyTeachingBlocked = true;
      }
      if (canUseTaskRehearsal && (directTeaching.test(heading) || userInstructionalWrapper(heading))) sawDirectTeaching = true;
      contextCues |= turnCues(heading);
      if (messageTimeList.test(heading)) timedRows = 0;
      else if (timedRows !== null && trimmed) {
        if (!timeEntry.test(heading.slice(0, 65))) timedRows = null;
        else if (++timedRows >= 2) {
          contextCues |= 2;
          timedRows = null;
        }
      }
      sawAudit ||= auditLine.test(heading);
      if (canUseExactRehearsal && trimmed) {
        if (directTeaching.test(heading) || !sawRecap && !sawAudit && teachingOpening.test(heading)) sawTeachingIntro = true;
        if (priorTurnHeading.test(heading)) recapRows = 0;
        else if (recapRows !== null) {
          if (!/^\s*\d+[.、)]\s*\S/.test(line)) recapRows = null;
          else if (++recapRows >= 2) {
            sawRecap = true;
            recapRows = null;
          }
        }
      }
      if ((canUseNumbered || canUseExactRehearsal || canUseTaskRehearsal) && trimmed) {
        const label = numberedChunk.exec(heading);
        rehearsalLabel = label ? { id: Number(label[1]), end: offset } : void 0;
      }
      if (canUseNumbered) {
        sawRoleTask ||= roleTask.test(heading);
        sawCurrentClock ||= currentClock.test(heading);
        sawElapsedClock ||= elapsedClock.test(heading);
        sawSplitRules ||= splitRules.test(heading);
        sawSplitAudit ||= splitAudit.test(heading);
        const chunk = numberedChunk.exec(heading);
        if (chunk) chunkStarts.push({ id: Number(chunk[1]), start, end: offset });
      }
    }
    sawTask ||= taskDeclaration.test(outside);
    const dispatch = expandedGrammar && clockAppend.test(trimmed) || beginAppend.test(trimmed) || executeAppend.test(trimmed) || describeAppend.test(trimmed.replace(/^[-*] +/, ""));
    const sequenced = canUseNumbered && sequencedAppend.test(trimmed);
    const rehearsalBoundary = canUseExactRehearsal && rehearsalDispatch(trimmed);
    const taskRehearsal = canUseTaskRehearsal && sawAudit && !sawDirectTeaching && positiveRehearsalDispatch(trimmed) && /^\[状态栏\]/.test(text.slice(offset).trimStart());
    if (sequenced || dispatch || rehearsalBoundary || taskRehearsal || replyLabel.test(trimmed)) {
      const weak = structural && replyLabel.test(trimmed);
      const twoCues = (contextCues & contextCues - 1) !== 0;
      const needsEcho = weak || structural && !twoCues;
      const oldProof = (dispatch || replyLabel.test(trimmed)) && !sequenced && (!weak || contextCues !== 0 && sawAudit) && sawTask && sawChecklist && sawComposition && (!structural || corroborated());
      const numberedEcho = !oldProof && canUseNumbered && (sequenced || dispatch) && sawCurrentClock && (sawRoleTask || sawElapsedClock) && (sawChecklist || sawSplitRules) && (sawAudit || sawSplitAudit) && chunkStarts.length >= 2;
      const exactEcho = rehearsals.length >= 2 && (rehearsalBoundary && !!(contextCues & 1) && !sawTeachingIntro && (sawRecap || twoCues) && sawAudit || numberedEcho);
      const drafted = oldProof || numberedEcho;
      candidates.push({ start, end: offset, needsEcho: !numberedEcho && needsEcho, numberedEcho, exactEcho, drafted, taskRehearsal });
    }
    sawChecklist ||= structural && ruleHeading.test(heading) || checklistHeading.test(outside) || expandedGrammar && clockChecklist.test(outside.trim());
    sawComposition ||= structural && composeHeading.test(heading) || compositionHeading.test(outside) || expandedGrammar && (clockComposition.test(outside.trim()) || chunkCount.test(outside.trim()));
  }
  const sawDraftStructure = !legacyTeachingBlocked && sawTask && sawChecklist && sawComposition;
  if ((structural || groupSpeakers) && candidates.length !== 1 || kind === "clock" && candidates.filter((c) => c.drafted).length !== 1) return { sawDraftStructure };
  const valid = candidates.flatMap(({ start, end, drafted, needsEcho, numberedEcho, exactEcho, taskRehearsal }) => {
    if (transcript && !drafted && !exactEcho && !taskRehearsal) return [];
    const rawBody = text.slice(end);
    const body = expandedGrammar ? rawBody : rawBody.replace(/\r\n/g, "\n");
    const firstLine = body.split(/\r?\n/).find((line) => line.trim());
    if (!firstLine || /^(?: {4}| {0,3}\t|\s*>)/.test(firstLine) || structural && /^\s*(?:\x60{3}|~{3})/.test(firstLine)) return [];
    const suffix = body.trim();
    const check = structural && /^[（(]/.test(suffix) ? stripHallucinatedTimestamps(suffix).trimStart() : suffix;
    if (!check || openingKind(normalizedPrefix(check), kind === "clock")) return [];
    if (structural && !groupSpeakers) {
      if (statusMode === "off" && /^\[(?:状态栏\]|(?:好感度|占有欲|焦虑值)[:：]|内心\])/.test(check)) return [];
      if (check.startsWith("[\u72B6\u6001\u680F]") && check.indexOf("[\u72B6\u6001\u680F]", 5) !== -1) return [];
    }
    const proveVisible = structural || kind === "clock";
    if (groupSpeakers ? !matchesGroupReply(check, groupSpeakers, proveVisible) : transcript && !matchesStatusContract(check, statusMode, proveVisible)) return [];
    const taskMatch = taskRehearsal && (exactRehearsal(check, start) || echoesCountedRehearsal(check, text.slice(0, start)));
    if (legacyTeachingBlocked && !taskMatch) return [];
    const exactMatch = exactEcho && exactRehearsal(check, start);
    if (!exactMatch && !taskMatch) {
      if (transcript && !drafted) return [];
      if (needsEcho && !echoesDraftedAnswer(check, fencedDrafts.filter((d) => d.end <= start).map((d) => text.slice(d.start, d.end)))) return [];
      if (numberedEcho && !echoesNumberedChunks(check, text, chunkStarts, start)) return [];
    }
    return [{ suffix, prefix: text.slice(0, taskMatch ? end : start) }];
  });
  return { ...valid.length === 1 && valid[0], sawDraftStructure };
}
var liveChatClock = /^(?:(?:当前|本轮|本次)(?:的)?(?:系统|当地|软件|真实)?|系统|当地|软件显示当前|现在)(?:的)?\s*时间\s*(?:为|是|[:：])|^(?:(?:the\s+)?(?:current|local|system)\s+(?:system\s+|local\s+)?time|time\s+now)\s*(?:is\b|[:：])/i;
var recentChatClock = /^(?:(?:上(?:一|次|次的|回|条|轮)|此前|最近|最后).{0,16}(?:消息|回复|回应|发言)|(?:对方|用户|角色|模型|助手).{0,16}(?:最近|刚才|最后|上一次|上一条|上一轮).{0,8}(?:消息|回复|回应|发言))(?:的)?\s*时间\s*(?:为|是|[:：])|^(?:(?:the\s+)?(?:previous|last)\s+(?:(?:assistant|user|character|model)(?:'s)?\s+)?(?:reply|message|response)(?:\s+(?:time|timestamp))?)\s*(?:was(?:\s+at)?\b|[:：])/i;
var preflightRules = /^(?:需要注意的(?:规则|约束|输出格式)|(?:先|再)?核对状态栏字段)\s*(?:[:：。.!！]|$)|^(?:(?:output\s+)?(?:rules|constraints|requirements)\s*[:：]|(?:check|review|verify)\s+(?:the\s+)?(?:status\s+(?:bar|panel)\s+fields|output\s+(?:format|rules|constraints))\b)/i;
var preflightComposition = /^(?:(?:拟定|草拟|构思|起草|组织|编排|计划)(?:实际|聊天|角色|发送的|给对方的|最终){0,3}(?:正文|回复|消息|内容|对话)|(?:聊天|正文|消息|回复)草稿)\s*[:：]|^(?:draft(?:ing)?\s+(?:(?:the|a|my)\s+)?(?:chat\s+)?(?:reply|response|message|dialogue)|(?:reply|response|message)\s+draft)\s*[:：]/i;
var preflightHandoff = /^(?:(?:这里是\s*|这是\s*|(?:现在|接下来)\s*(?:发送|输出|给出)\s*)?(?:最终|正式|实际)(?:的)?(?:回复|回答|输出|消息|正文)|(?:here(?:'s|\s+is)\s+the\s+)?(?:final|actual)\s+(?:answer|response|reply|message))\s*[:：][ \t]*(.*)$/i;
var informalHandoff = /^(?:(?:好|好的|好了)[，,]\s*)?(?:现在|接下来)?\s*(?:就|直接|只)?(?:发(?:送)?|回复|输出)(?:这(?:一)?(?:句|条|版)|给(?:用户|对方))?\s*[:：][ \t]*(.*)$/;
var selfReviewLead = /^(?:(?:我)?(?:得|要|应当|应该|需要|必须|可以|先|让我|先来|来|再|重新|接下来|现在|好[，,]?|嗯[，,]?)?\s*(?:先)?(?:查(?:看|阅|一下)|回顾|复盘|确认|过一遍|核对|检查|梳理|分析|考虑|想一下|思考|推理|审阅|读|重看|回看).{0,30}(?:上下文|语境|时间|状态栏|角色状态|提示词|指令|这轮|本轮|输出格式)|(?:思考|推理|分析)过程\s*[:：]|(?:let\s+me|let['’]s|first\b|(?:i\s+)?(?:need|should|must)\s+to)\s*.{0,38}\b(?:review|check|look at|analy[sz]e|consider|think|reason|context|instructions)|(?:review|check|analy[sz]e|consider)\s+(?:the\s+)?(?:current\s+)?(?:context|instructions|time)\b)/i;
var possibleReviewPrologue = /^(?:我(?:想先|需要|得|应该|要先|先)|先(?:把|想|看|重|考)|(?:let\s+me|let['’]s|first\b|i\s+(?:need|should|must)\s+to)\b)/i;
var thinkingTags = ["think", "thinking", "thought", "reasoning", "\u601D\u8003", "\u601D\u8003\u8FC7\u7A0B", "\u63A8\u7406\u8FC7\u7A0B"];
var nativeFields = /(?:^|\n)((?:\[(?:好感度|占有欲|焦虑值)\s*[:：]\s*\d{1,3}\s*\][ \t]*){3}\s*)$/;
function incompleteNativeEnvelope(text) {
  let rest = text;
  const names = ["[\u597D\u611F\u5EA6", "[\u5360\u6709\u6B32", "[\u7126\u8651\u503C"];
  for (let i = 0; i < names.length; i++) {
    const tag = /^\[(?:好感度|占有欲|焦虑值)\s*[:：]\s*\d{1,3}\s*\][ \t]*/.exec(rest);
    if (!tag) return names.some((name) => name.startsWith(rest) || rest.startsWith(name) && !/[\]\r\n]/.test(rest));
    rest = rest.slice(tag[0].length);
  }
  rest = rest.trimStart();
  return "[\u5185\u5FC3]".startsWith(rest) || rest.startsWith("[\u5185\u5FC3]") && !rest.includes("[/\u5185\u5FC3]");
}
function startsPreflight(line) {
  const heading = planningHeading(line);
  return !!(openingKind(normalizedPrefix(line), true) || liveChatClock.test(heading) || recentChatClock.test(heading) || metaReviewOpening.test(heading) || selfReviewLead.test(heading) || possibleReviewPrologue.test(heading) && /^.{0,90}(?:检查|查看|梳理|分析|重看|核对)(?:当前|本轮|之前的?)?(?:上下文|语境|提示词|指令|状态栏|输出格式)/.test(heading));
}
function waitingForReviewLead(text, ordinaryLimit) {
  if (/[\r\n。！？.!?]/.test(text)) return false;
  return text.length < (possibleReviewPrologue.test(text) ? 96 : ordinaryLimit);
}
function possibleThinkingStart(text) {
  if (!text.startsWith("<")) return false;
  const lower = text.toLowerCase();
  return thinkingTags.some((tag) => `<${tag}>`.startsWith(lower) || lower.startsWith(`<${tag}>`));
}
function inspectExplicitThinking(text, mode) {
  const body = mode === "off" ? null : afterStatus(text.trimStart(), mode);
  const lead = (body ?? text).trimStart();
  if (!possibleThinkingStart(lead)) return void 0;
  const opener = thinkingTags.map((tag) => `<${tag}>`).find((tag) => lead.toLowerCase().startsWith(tag));
  if (!opener) return void 0;
  const at = text.length - lead.length;
  const indent = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
  if (/^(?: {4}| {0,3}\t)/.test(indent)) return void 0;
  const literals = chatLiteralRegions(maskFaceBackticks(text), thinkingTags);
  const span = literals.find((region) => region.kind === "html" && region.start === at);
  const closing = `</${opener.slice(1)}`;
  if (!span?.closed || text.slice(span.end - closing.length, span.end).toLowerCase() !== closing) return { draft: text };
  const suffix = text.slice(span.end).trim();
  if (!suffix || possibleThinkingStart(suffix)) return { draft: text };
  const envelope = body !== null && afterStatus(suffix, mode) === null ? text.slice(0, text.length - body.length) + "\n" : "";
  return { draft: text.slice(at + opener.length, span.end - closing.length), suffix: envelope + suffix };
}
function inspectChatPreflight(text, mode, fields) {
  const lead = text.trimStart();
  const body = mode !== "off" ? afterStatus(lead, mode) : null;
  const envelopeEnd = body === null ? 0 : text.length - body.length;
  const reviewStart = body === null ? 0 : text.length - body.trimStart().length;
  const first = text.slice(reviewStart).split(/\r?\n/, 1)[0];
  const labelled = /^(?:思考过程|推理过程|分析过程|thinking process|reasoning process)\s*[:：]/i.test(planningHeading(first));
  if (!labelled && (!timeEntry.test(text) || body !== null && !startsPreflight(first))) return void 0;
  const literals = chatLiteralRegions(maskFaceBackticks(text));
  const displays = chatDisplayRegions(text);
  const blocked = [...literals, ...displays].sort((a, b) => a.start - b.start);
  let clock = false, prior = false, rules = false, composeEnd = -1;
  let region = 0, meaningfulRows = 0;
  let isolatedQuote;
  const handoffs = [];
  const quoteEnd = { '"': '"', "\u201C": "\u201D", "\u2018": "\u2019", "\u300C": "\u300D", "\u300E": "\u300F" };
  for (const row of text.slice(reviewStart).matchAll(/[^\n]*(?:\n|$)/g)) {
    const source = row[0];
    const start2 = reviewStart + row.index;
    if (!source.trim() || /^(?: {4}| {0,3}\t|\s*>)/.test(source)) continue;
    const heading = planningHeading(source);
    const at = start2 + Math.max(0, source.search(/\S/));
    while (blocked[region]?.end <= at) region++;
    if (blocked[region]?.start <= at) continue;
    if (isolatedQuote) {
      if (heading.endsWith(isolatedQuote)) isolatedQuote = void 0;
      continue;
    }
    const close = quoteEnd[heading[0]];
    if (close) {
      if (!heading.slice(1).includes(close)) isolatedQuote = close;
      continue;
    }
    if (!handoffs.length && (directTeaching.test(heading) || userInstructionalWrapper(heading) || !clock && teachingOpening.test(heading))) return void 0;
    if (labelled) {
      const label = preflightHandoff.exec(heading);
      if (label) handoffs.push({ start: start2, end: label[1] ? start2 + source.search(/[:：]/) + 1 : start2 + source.length });
      continue;
    }
    if (!clock && ++meaningfulRows > 5) return void 0;
    if (composeEnd >= 0) {
      const label = preflightHandoff.exec(heading) || informalHandoff.exec(heading);
      if (label || positiveRehearsalDispatch(source.trim()) || clockAppend.test(source.trim()) || describeAppend.test(source.trim())) {
        const end = label?.[1] ? start2 + source.search(/[:：]/) + 1 : start2 + source.length;
        handoffs.push({ start: start2, end });
      }
      continue;
    }
    if (rules && (preflightComposition.test(heading) || composeHeading.test(heading))) {
      composeEnd = start2 + source.length;
      continue;
    }
    if (clock && prior && (preflightRules.test(heading) || ruleHeading.test(heading))) rules = true;
    if (rules) continue;
    for (const clause of heading.split(/[。！？;；]|\.(?:\s+|$)/)) {
      const time = clause.trim();
      if (!timeEntry.test(time)) continue;
      if (liveChatClock.test(time)) clock = true;
      if (clock && recentChatClock.test(time)) prior = true;
    }
  }
  if (labelled ? !handoffs.length : composeEnd < 0) return void 0;
  const hasBody = (value) => hasVisibleLead(value) && !startsPreflight(value.trimStart().split(/\r?\n/, 1)[0]);
  const hasExpectedEnvelope = (suffix2) => {
    const body2 = afterStatus(suffix2, mode);
    return body2 !== null && hasBody(body2) && (mode !== "custom" || !fields || hasCompleteStatusSchemaLead(suffix2, fields));
  };
  const wholeDraft = { draft: text };
  if (handoffs.length > 1) return wholeDraft;
  const handoff = handoffs[0];
  if (handoff) {
    const rawBody = text.slice(handoff.end);
    if (/^(?: {4}| {0,3}\t| *>)/.test(rawBody.split(/\r?\n/).find((line) => line.trim()) ?? "")) return void 0;
    const suffix2 = rawBody.trim();
    if (hasExpectedEnvelope(suffix2)) return { suffix: suffix2, draft: text.slice(reviewStart, handoff.start) };
    if (mode === void 0 && body === null && hasBody(suffix2)) return { suffix: suffix2, draft: text.slice(0, handoff.start) };
    if (body !== null && hasBody(suffix2) && !/\[\/?(?:状态栏|内心)\]/.test(suffix2) && (mode !== "custom" || !fields || hasCompleteStatusSchemaLead(lead, fields))) {
      const envelope = text.slice(0, reviewStart);
      return { suffix: envelope + (reviewStart === envelopeEnd ? "\n" : "") + suffix2, draft: text.slice(reviewStart, handoff.start) };
    }
    return labelled ? void 0 : wholeDraft;
  }
  if (body !== null || mode === "off") return wholeDraft;
  const formal = displays.filter((display2) => display2.closed && display2.start >= composeEnd && (display2.tag === "\u72B6\u6001\u680F" ? mode !== "native" : mode !== "custom"));
  if (formal.length !== 1) return wholeDraft;
  const display = formal[0];
  const native = display.tag === "\u5185\u5FC3" ? nativeFields.exec(text.slice(0, display.start)) : void 0;
  if (display.tag === "\u5185\u5FC3" && !native) return wholeDraft;
  const start = native ? display.start - native[1].length : display.start;
  const draft = text.slice(composeEnd, start).trim();
  const suffix = text.slice(start).trim();
  const visible = afterStatus(suffix, mode)?.trimStart().replace(/^\[引用[:：][^\]\n]+\]\s*/, "");
  if (!draft || !visible || !/^[^\[<>`~]/.test(visible) || !hasBody(visible) || !hasExpectedEnvelope(suffix) || !/^\s*$/.test(text.slice(text.lastIndexOf("\n", start - 1) + 1, start))) return wholeDraft;
  return { suffix, draft: text.slice(0, start) };
}
function createChatReplyFilter(enabled, statusMode, recoverLocalDraft = false, groupSpeakers, correlatedLettersRequest = false, expectedStatusFields, contextNames, trustedScheduledReview = correlatedLettersRequest) {
  let checking = enabled;
  let inspectWhole = enabled && recoverLocalDraft;
  const gateCustomPreview = inspectWhole && statusMode === "custom" && !groupSpeakers;
  const inspectPreflight = inspectWhole && !groupSpeakers;
  let source = "";
  let staged = false;
  let emitted = false;
  let replacement;
  const expectedStart = (value) => {
    const line = value.trimStart();
    if (groupSpeakers) return groupSpeakers.some((name) => line.startsWith("[" + name + "]:"));
    return statusMode !== "off" && statusMode !== "native" && line.startsWith("[\u72B6\u6001\u680F]") || statusMode !== "off" && statusMode !== "custom" && /^\[(?:好感度|占有欲|焦虑值)\s*[:：]/.test(line);
  };
  const intactFormalLead = (s) => {
    if (!expectedStart(s)) return false;
    const start = s.trimStart();
    if (!groupSpeakers) return matchesStatusContract(start, statusMode) && (statusMode !== "custom" || !expectedStatusFields || hasCompleteStatusSchemaLead(start, expectedStatusFields));
    const header = /^\[[^\]\n]{1,32}\]:/.exec(start);
    if (!header) return false;
    const firstBody = start.slice(header[0].length).split(/^\[[^\]\n]{1,32}\]:/m, 1)[0].trim();
    if (!firstBody || firstBody[0] === "[" && !firstBody.includes("]")) return false;
    return !/^\[(?:状态栏\]|(?:好感度|占有欲|焦虑值)[:：]|内心\])/.test(firstBody) || matchesStatusContract(firstBody, void 0);
  };
  let pending = "";
  let kind = null;
  let original;
  let recoveredDraft;
  let unresolvedDraft;
  const recover = (raw, suffix, draft) => {
    original = raw;
    recoveredDraft = draft;
    if (!emitted) return suffix;
    replacement = suffix;
    return "";
  };
  return {
    get replacement() {
      return replacement;
    },
    get recoveredDraft() {
      return recoveredDraft;
    },
    get original() {
      return original;
    },
    get unresolvedDraft() {
      return unresolvedDraft;
    },
    push(chunk) {
      if (!checking) {
        if (inspectWhole) source += chunk;
        if (chunk) emitted = true;
        return chunk;
      }
      pending += chunk;
      if (kind || staged) return "";
      if (/^\s*[（(][\d: -]{0,16}$/.test(pending)) return "";
      const prefix = normalizedPrefix(pending);
      kind = openingKind(prefix, recoverLocalDraft);
      if (kind || "thought ".startsWith(prefix) || recoverLocalDraft && clockOpening.startsWith(prefix) || [...headers, ...ambiguousHeaders, ...transcriptOpenings].some((header) => header.startsWith(prefix))) return "";
      if (inspectWhole) {
        const holdThoughtTag = (visible) => {
          if (!inspectPreflight || !possibleThinkingStart(visible)) return false;
          if (visible.includes(">")) staged = true;
          return true;
        };
        if (holdThoughtTag(pending.trimStart())) return "";
        if (inspectPreflight && expectedStart(pending)) {
          const lead = pending.trimStart();
          const visible = afterStatus(lead, statusMode)?.trimStart();
          if (visible !== void 0) {
            if (holdThoughtTag(visible)) return "";
            if (startsPreflight(visible.split(/\r?\n/, 1)[0])) {
              staged = true;
              return "";
            }
            if (waitingForReviewLead(visible, 48) && !/^\[.+?\]/.test(visible)) return "";
          } else if (incompleteNativeEnvelope(lead)) return "";
        }
        if (gateCustomPreview) {
          const lead = pending.trimStart();
          if ("[\u72B6\u6001\u680F]".startsWith(lead)) return "";
          if (!expectedStart(lead)) {
            staged = true;
            return "";
          }
          if (!intactFormalLead(pending)) return "";
          inspectWhole = false;
          source = "";
        } else if (expectedStart(pending)) {
          if (intactFormalLead(pending)) {
            inspectWhole = false;
            source = "";
          }
        } else {
          const firstClause = pending.trimStart();
          const first = firstClause.split(/\r?\n/, 1)[0].slice(0, 100);
          if (turnCues(first) || inspectPreflight && startsPreflight(first) || ruleHeading.test(planningHeading(first)) || composeHeading.test(planningHeading(first))) {
            staged = true;
            return "";
          }
          if (waitingForReviewLead(firstClause, 28)) return "";
        }
      }
      checking = false;
      emitted = !!pending;
      if (inspectWhole) source = pending;
      const output = pending;
      pending = "";
      return output;
    },
    flush() {
      if (inspectWhole && checking) source = pending;
      const preflight = inspectWhole && inspectPreflight ? inspectExplicitThinking(source, statusMode) ?? inspectChatPreflight(source, statusMode, expectedStatusFields) : void 0;
      if (preflight?.suffix) return recover(source, preflight.suffix, preflight.draft);
      if (inspectWhole && !intactFormalLead(source)) {
        const firstHeading = source.trimStart().split(/\r?\n/, 1)[0];
        const structure = statusMode === "custom" && !groupSpeakers && !teachingOpening.test(firstHeading) && !directTeaching.test(firstHeading) && !userInstructionalWrapper(firstHeading) ? recoverRehearsedCustomReply(source, (line) => directTeaching.test(line) || userInstructionalWrapper(line), (line) => teachingOpening.test(line), expectedStatusFields, contextNames, trustedScheduledReview && hasPlannedTaskProvenance(source), trustedScheduledReview) : void 0;
        const found = structure ?? (/append_chunk|最终|正式|final\s+(?:answer|response)/i.test(source) ? finalReply(source, "structural", statusMode, groupSpeakers, trustedScheduledReview) : void 0);
        if (found?.suffix && found.prefix) return recover(source, found.suffix, found.prefix);
      }
      if (preflight) {
        original = source;
        unresolvedDraft = source;
        if (emitted) replacement = "";
        return "";
      }
      if (!kind || kind === "ambiguous" && !planningSignal.test(pending)) return pending;
      const { suffix, prefix, sawDraftStructure } = finalReply(pending, kind, statusMode, groupSpeakers);
      if ((kind === "transcript" || kind === "clock") && !sawDraftStructure) return pending;
      if ((groupSpeakers || kind === "clock") && !suffix) return pending;
      original = pending;
      if (suffix) {
        if (recoverLocalDraft) recoveredDraft = prefix;
        return suffix;
      }
      if (kind === "explicit" || sawDraftStructure) {
        unresolvedDraft = pending;
        return "";
      }
      original = void 0;
      return pending;
    }
  };
}
function readCompleteChatReply(raw, mode, expectedStatusFields, contextNames, trustedScheduledReview = false) {
  const inferredMode = mode ?? (/\[状态栏\][\s\S]*?\[\/状态栏\]/.test(raw) ? "custom" : void 0);
  const filter = createChatReplyFilter(true, inferredMode, true, void 0, false, expectedStatusFields, contextNames, trustedScheduledReview);
  const head = filter.push(raw);
  const tail = filter.flush();
  return {
    text: filter.replacement ?? head + tail,
    draft: filter.recoveredDraft,
    unresolved: filter.unresolvedDraft,
    original: filter.original
  };
}
function isScheduledPushReply(triggerKey) {
  return /^(?:followup|timedwake|idle|periodcare):[^\s]+$/.test(triggerKey ?? "");
}

// supabase/functions/push-generate/index.ts
function b64urlToBytes(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}
function bytesToB64url(bytes) {
  let raw = "";
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function concatBytes(...parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
var utf8 = (value) => new TextEncoder().encode(value);
async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    key,
    length * 8
  );
  return new Uint8Array(bits);
}
async function encryptWebPushPayload(p256dhB64, authB64, payload) {
  const uaPublic = b64urlToBytes(p256dhB64);
  const authSecret = b64urlToBytes(authB64);
  const ephemeral = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, ephemeral.privateKey, 256));
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey));
  const ikm = await hkdf(authSecret, ecdh, concatBytes(utf8("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, utf8("Content-Encoding: nonce\0"), 12);
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const plaintext = concatBytes(utf8(payload), new Uint8Array([2]));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce },
    aesKey,
    plaintext
  ));
  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concatBytes(header, ciphertext);
}
async function buildVapidAuth(endpoint, subject, publicKeyB64, privateKeyB64) {
  const pub = b64urlToBytes(publicKeyB64);
  const jwk = {
    kty: "EC",
    crv: "P-256",
    d: privateKeyB64,
    x: bytesToB64url(pub.slice(1, 33)),
    y: bytesToB64url(pub.slice(33, 65))
  };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const header = bytesToB64url(utf8(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = bytesToB64url(utf8(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1e3) + 12 * 3600,
    sub: subject
  })));
  const signingInput = `${header}.${claims}`;
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    utf8(signingInput)
  ));
  return `vapid t=${signingInput}.${bytesToB64url(signature)}, k=${publicKeyB64}`;
}
async function sendWebPushRaw(sub, payload, vapid, ttl) {
  const body = await encryptWebPushPayload(sub.p256dh, sub.auth, payload);
  const authorization = await buildVapidAuth(sub.endpoint, vapid.subject, vapid.publicKey, vapid.privateKey);
  const response = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: authorization,
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(ttl),
      Urgency: "high"
    },
    body
  });
  await response.text().catch(() => "");
  return response.status;
}
function textFromUnknownContent(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => {
      const item = part && typeof part === "object" ? part : {};
      if (typeof item.text === "string") return item.text;
      return "";
    }).filter(Boolean).join("\n");
  }
  return content == null ? "" : String(content);
}
function extractResponseText(providerKind, data) {
  if (providerKind === "anthropic") {
    const blocks = data.content;
    let text2 = "";
    for (const block of Array.isArray(blocks) ? blocks : []) {
      const item = block;
      if (item.type === "text") text2 += item.text ?? "";
    }
    return text2;
  }
  if (providerKind === "gemini") {
    const parts = data.candidates?.[0]?.content?.parts || [];
    let text2 = "";
    for (const part of parts) {
      const item = part;
      if (!item.functionCall && !item.thought) text2 += item.text ?? "";
    }
    return text2;
  }
  const d = data;
  const messageText = textFromUnknownContent(d.choices?.[0]?.message?.content);
  const text = (messageText.trim() ? messageText : "") || (typeof d.choices?.[0]?.text === "string" ? d.choices[0].text.trim() : "") || (typeof d.output?.text === "string" ? d.output.text.trim() : "") || (typeof d.response === "string" ? d.response.trim() : "");
  return text;
}
function extractProviderReasoning(providerKind, data) {
  const d = data;
  if (providerKind === "anthropic") return (Array.isArray(d.content) ? d.content : []).filter((p) => p?.type === "thinking").map((p) => p.thinking ?? "").join("\n");
  if (providerKind === "gemini") return (d.candidates?.[0]?.content?.parts ?? []).filter((p) => p.thought === true).map((p) => p.text ?? "").join("\n");
  return textFromUnknownContent(d.choices?.[0]?.message?.reasoning_content ?? d.choices?.[0]?.message?.reasoning ?? "");
}
var RICH_MEDIA_NAMES = /* @__PURE__ */ new Set(["\u7EA2\u5305", "\u8F6C\u8D26", "\u7167\u7247", "\u4F4D\u7F6E", "\u8868\u60C5\u5305", "\u5F15\u7528", "\u8BED\u97F3", "\u97F3\u4E50"]);
function stripStateValues(text) {
  const regex = /\[([^\[\]:：]+)[：:](\d+(?:\.\d+)?)\]/g;
  return text.replace(regex, (m, rawName) => {
    const name = rawName.trim();
    if (!name || /^\d+$/.test(name) || RICH_MEDIA_NAMES.has(name)) return m;
    return "";
  });
}
function humanizeSegment(segment) {
  const marker = segment.match(/^\[([^\][：:]{1,12})[：:]([\s\S]*?)\]$/);
  if (!marker) return segment;
  const kind = marker[1];
  if (/表情包/.test(kind)) return "[\u8868\u60C5\u5305]";
  if (/图片|照片|图片描述/.test(kind)) return `\u53D1\u4E86\u4E00\u5F20\u7167\u7247: ${marker[2].slice(0, 40)}`;
  if (/语音通话/.test(kind)) return "\u53D1\u8D77\u4E86\u8BED\u97F3\u901A\u8BDD";
  if (/视频通话/.test(kind)) return "\u53D1\u8D77\u4E86\u89C6\u9891\u901A\u8BDD";
  if (/语音/.test(kind)) return "[\u8BED\u97F3]";
  if (/红包/.test(kind)) return "[\u7EA2\u5305]";
  if (/转账/.test(kind)) return "[\u8F6C\u8D26]";
  if (/位置/.test(kind)) return "[\u4F4D\u7F6E]";
  if (/拍一拍|拍了拍/.test(kind)) return "\u62CD\u4E86\u62CD\u4F60";
  return segment;
}
function splitResponseForPushPreview(rawText) {
  let text = stripStateValues(extractChatDisplayRegions(rawText).cleaned);
  text = text.replace(/\n{3,}/g, "\n\n").trim();
  return text.split(/\n\n+/).map((segment) => humanizeSegment(segment.trim())).map((segment) => segment.replace(/\s+/g, " ").trim()).filter(Boolean);
}
function base64ToBytes(value) {
  const raw = atob(value);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}
async function encryptPayload(plain, secret) {
  const keyBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${secret}:push-job-v1`));
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const combined = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plain)
  ));
  const ct = combined.slice(0, combined.length - 16);
  const tag = combined.slice(combined.length - 16);
  const toB64 = (bytes) => {
    let raw = "";
    for (const b of bytes) raw += String.fromCharCode(b);
    return btoa(raw);
  };
  return { v: 1, iv: toB64(iv), tag: toB64(tag), ct: toB64(ct) };
}
async function decryptPayload(payload, serviceKey) {
  const keyBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${serviceKey}:push-job-v1`));
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  const ct = base64ToBytes(payload.ct);
  const tag = base64ToBytes(payload.tag);
  const combined = new Uint8Array(ct.length + tag.length);
  combined.set(ct);
  combined.set(tag, ct.length);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(payload.iv) },
    key,
    combined
  );
  return new TextDecoder().decode(plain);
}
var sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
var DAILY_GENERATION_CAP = 50;
Deno.serve(async (req) => {
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceKey) return new Response("missing env", { status: 200 });
  const { jobId, token } = await req.json().catch(() => ({}));
  if (!jobId || !token) return new Response("bad request", { status: 400 });
  const restHeaders = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" };
  const rest = (path, init) => fetch(`${supabaseUrl}/rest/v1/${path}`, {
    ...init,
    headers: { ...restHeaders, ...init?.headers ?? {} }
  });
  const secretResponse = await rest("push_server_config?id=eq.main&select=cron_secret,payload_key,site_origin&limit=1");
  const secretRows = secretResponse.ok ? await secretResponse.json() : [];
  const cronSecret = secretRows[0]?.cron_secret || "";
  const payloadKey = secretRows[0]?.payload_key || "";
  const siteOrigin = secretRows[0]?.site_origin || "";
  if (!cronSecret || String(token) !== cronSecret) {
    return new Response("forbidden", { status: 403 });
  }
  const claim = await rest(`push_jobs?id=eq.${encodeURIComponent(jobId)}&status=eq.pending&execute_at=lte.${encodeURIComponent((/* @__PURE__ */ new Date()).toISOString())}&kind=in.(followup,reply_bailout,timed_task)`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ status: "running", updated_at: (/* @__PURE__ */ new Date()).toISOString() })
  });
  const claimed = claim.ok ? await claim.json() : [];
  const job = claimed[0];
  if (!job) return new Response("already claimed", { status: 200 });
  const finish = (status, note) => rest(`push_jobs?id=eq.${encodeURIComponent(job.id)}`, {
    method: "PATCH",
    body: JSON.stringify({ status, result_note: note.slice(0, 300), updated_at: (/* @__PURE__ */ new Date()).toISOString() })
  }).catch(() => void 0);
  const startedAt = Date.now();
  const progress = (note) => rest(`push_jobs?id=eq.${encodeURIComponent(job.id)}`, {
    method: "PATCH",
    body: JSON.stringify({ result_note: `[${Math.round((Date.now() - startedAt) / 1e3)}s] ${note}`.slice(0, 300), updated_at: (/* @__PURE__ */ new Date()).toISOString() })
  }).catch(() => void 0);
  const runJob = async () => {
    try {
      if (!payloadKey) {
        await finish("failed", "payload_key missing (open push settings once to bootstrap)");
        return;
      }
      const payload = JSON.parse(await decryptPayload(job.payload, payloadKey));
      const subscriptionResponse = await rest(`push_subscriptions?user_id=eq.${encodeURIComponent(job.user_id)}&select=endpoint,p256dh,auth`);
      if (!subscriptionResponse.ok) throw new Error("Cannot load job subscriptions");
      const subs = await subscriptionResponse.json();
      if (!Array.isArray(subs)) throw new Error("Invalid subscription response");
      if (subs.length === 0) {
        await finish("done", "no_subscription");
        return;
      }
      const dayStart = `${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}T00:00:00Z`;
      const capResponse = await rest(
        `push_outbox?user_id=eq.${encodeURIComponent(job.user_id)}&created_at=gte.${encodeURIComponent(dayStart)}&meta->>pushGenerated=eq.true&select=id&limit=${DAILY_GENERATION_CAP + 1}`
      );
      const todayRows = capResponse.ok ? await capResponse.json() : [];
      if (todayRows.length >= DAILY_GENERATION_CAP) {
        await finish("done", `daily cap (${DAILY_GENERATION_CAP}) reached`);
        return;
      }
      await progress("llm request started");
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3e5);
      let llmResponse;
      try {
        llmResponse = await fetch(payload.request.url, {
          method: "POST",
          headers: payload.request.headers,
          body: JSON.stringify(payload.request.body),
          signal: controller.signal
        });
      } finally {
        clearTimeout(timeout);
      }
      if (!llmResponse.ok) {
        const errorText = await llmResponse.text().catch(() => "");
        await finish("failed", `api ${llmResponse.status}: ${errorText.slice(0, 200)}`);
        return;
      }
      const data = await llmResponse.json();
      const rawProviderText = extractResponseText(payload.request.providerKind, data);
      const providerReasoning = extractProviderReasoning(payload.request.providerKind, data);
      const requestedMode = payload.merge?.replyStatusMode;
      const replyMode = requestedMode === "off" || requestedMode === "native" || requestedMode === "custom" ? requestedMode : void 0;
      const replyFields = Array.isArray(payload.merge?.replyStatusFields) && payload.merge.replyStatusFields.every((f) => typeof f === "string") ? payload.merge.replyStatusFields : void 0;
      const tagged = typeof payload.merge?.replyThinkingTag === "string" ? readOnlineThinkingEnvelope(rawProviderText, payload.merge.replyThinkingTag) : null;
      const reply = readCompleteChatReply(tagged?.text ?? rawProviderText, replyMode, replyFields, { characterName: payload.merge?.characterName, userName: payload.merge?.userName }, (job.kind === "timed_task" || job.kind === "followup") && isScheduledPushReply(job.trigger_key));
      const reasoningText = tagged ? tagged.thinking : providerReasoning;
      let rawText = stripHallucinatedTimestamps(reply.text).trim();
      if (!rawText && !reply.unresolved) {
        await finish("failed", "empty response");
        return;
      }
      const callMarkers = [
        /\[我向[^\]\r\n]{1,80}发起了语音通话\]/,
        /【我向[^】\r\n]{1,80}发起了语音通话】/,
        /\[我发起了语音通话\]/,
        /【我发起了语音通话】/,
        /【拨打电话】/
      ];
      let deliverAsCall = false;
      {
        const head = rawText.slice(0, 200);
        const regions = chatProtocolRegions(rawText);
        const matched = callMarkers.map((pattern) => {
          const matches = head.matchAll(new RegExp(pattern.source, "g"));
          const match = [...matches].find((m) => isChatProtocolStart(regions, m.index));
          return match ? { marker: match[0], index: match.index } : null;
        }).filter((item) => item !== null).sort((a, b) => a.index - b.index)[0];
        if (matched) {
          deliverAsCall = true;
          rawText = (rawText.slice(0, matched.index) + rawText.slice(matched.index + matched.marker.length)).trim();
          if (!rawText) rawText = "\u2026\u2026";
        }
      }
      await progress(`llm ok, ${rawText.length} chars${deliverAsCall ? ", call" : ""}`);
      const ownership = await rest(`push_jobs?id=eq.${encodeURIComponent(job.id)}&status=eq.running&select=id`);
      if (!ownership.ok) throw new Error("Cannot verify job ownership");
      if (!(await ownership.json()).length) return;
      const outboxResponse = await rest("push_outbox", {
        method: "POST",
        body: JSON.stringify([{
          id: `out_${crypto.randomUUID()}`,
          user_id: job.user_id,
          job_id: job.id,
          session_id: payload.merge?.sessionId ?? null,
          trigger_key: job.trigger_key,
          raw_text: rawText,
          meta: {
            ...payload.merge ?? {},
            pushGenerated: true,
            replyBoundaryV1: true,
            rawProviderText,
            ...reasoningText ? { reasoningText } : {},
            ...providerReasoning ? { providerReasoningText: providerReasoning } : {},
            ...reply.draft ? { recoveredDraftText: reply.draft } : {},
            ...reply.unresolved ? { replyBoundaryUnresolved: true } : {},
            ...typeof payload.request.body.model === "string" ? { providerModel: payload.request.body.model } : {}
          }
        }])
      });
      if (!outboxResponse.ok) {
        const detail = await outboxResponse.text().catch(() => "");
        await finish("failed", `outbox write failed: ${detail.slice(0, 180) || outboxResponse.status}`);
        return;
      }
      if (reply.unresolved) {
        await finish("done", "unresolved draft retained without message or notification");
        return;
      }
      await progress("outbox written, pushing");
      const vapidResponse = await rest("push_server_config?id=eq.main&select=vapid_public_key,vapid_private_key&limit=1");
      const vapidRows = vapidResponse.ok ? await vapidResponse.json() : [];
      const vapidRow = vapidRows[0];
      let pushed = 0;
      const pushErrors = [];
      const webSubs = subs.filter((sub) => !sub.endpoint.startsWith("shell:"));
      const hasShellSub = webSubs.length < subs.length;
      const vapid = vapidRow ? { publicKey: vapidRow.vapid_public_key, privateKey: vapidRow.vapid_private_key, subject: siteOrigin || "mailto:push@ai-phone.local" } : null;
      if (!vapid && webSubs.length > 0) pushErrors.push("no vapid config");
      const title = payload.notify?.title || "\u5C0F\u624B\u673A";
      const callSessionId = typeof payload.merge?.sessionId === "string" ? payload.merge.sessionId : "";
      const targetUrl = deliverAsCall && callSessionId ? `/?ring=${encodeURIComponent(callSessionId)}&rt=${Date.now()}` : payload.notify?.url || "/";
      let parts = deliverAsCall ? ["\u6765\u7535\u8BDD\u4E86\u2026"] : splitResponseForPushPreview(rawText).slice(0, 6);
      if (parts.length === 0) parts = ["\u53D1\u6765\u4E00\u6761\u6D88\u606F"];
      for (let index = 0; index < parts.length; index += 1) {
        if (index > 0) await sleep(500);
        const partBody = parts[index].slice(0, 80);
        const message = JSON.stringify({
          type: deliverAsCall ? "incoming_call" : "chat_outbox",
          title: deliverAsCall ? `\u{1F4DE} ${title}` : title,
          body: partBody,
          tag: `${job.id}-${index}`,
          url: targetUrl,
          ...deliverAsCall ? { sessionId: callSessionId, callTs: Date.now() } : {}
        });
        if (vapid) {
          for (const sub of webSubs) {
            try {
              const status = await sendWebPushRaw(sub, message, vapid, 3600);
              if (status === 404 || status === 410) {
                await rest(`push_subscriptions?endpoint=eq.${encodeURIComponent(sub.endpoint)}`, { method: "DELETE" }).catch(() => void 0);
              } else if (status >= 400) {
                pushErrors.push(`http ${status}`);
              } else {
                pushed += 1;
              }
            } catch (err) {
              pushErrors.push((err instanceof Error ? err.message : String(err)).slice(0, 80));
            }
          }
        }
        if (hasShellSub) {
          try {
            const response = await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
              method: "POST",
              headers: restHeaders,
              body: JSON.stringify({
                messages: [{
                  topic: `shellpush:${job.user_id}`,
                  event: "notify",
                  payload: {
                    title: deliverAsCall ? `\u{1F4DE} ${title}` : title,
                    body: partBody,
                    url: targetUrl,
                    // 老壳不认识这些字段 → 照常显示普通通知，自然向下兼容
                    ...deliverAsCall ? { kind: "call", characterName: title, sessionId: callSessionId, callTs: Date.now() } : {}
                  }
                }]
              })
            });
            await response.text().catch(() => void 0);
            if (response.ok) pushed += 1;
            else pushErrors.push(`shell http ${response.status}`);
          } catch (err) {
            pushErrors.push(`shell ${(err instanceof Error ? err.message : String(err)).slice(0, 60)}`);
          }
        }
        await progress(`pushed ${index + 1}/${parts.length}${pushErrors.length ? `, errors: ${pushErrors[0]}` : ""}`);
      }
      const idleRepeat = payload.merge?.idleRepeat;
      if (idleRepeat && Number(idleRepeat.remaining) > 0 && Number(idleRepeat.intervalMs) > 0) {
        const minMs = Number(idleRepeat.intervalMs), maxMs = Math.max(minMs, Number(idleRepeat.maxIntervalMs) || minMs);
        const intervalMs = (minMs + Math.random() * (maxMs - minMs)) * (1 + (Number(idleRepeat.growthCount) || 0) * 0.5);
        let nextFire = Date.now() + intervalMs;
        const quiet = idleRepeat.quietWin;
        if (quiet && Number.isFinite(quiet.startMin) && Number.isFinite(quiet.endMin)) {
          const localMinutes = (Math.floor(nextFire / 6e4) + quiet.tzOffsetMin) % 1440;
          const inQuiet = quiet.startMin < quiet.endMin ? localMinutes >= quiet.startMin && localMinutes < quiet.endMin : localMinutes >= quiet.startMin || localMinutes < quiet.endMin;
          if (inQuiet) {
            const untilEnd = (quiet.endMin - localMinutes + 1440) % 1440;
            nextFire += untilEnd * 6e4 + (1 + Math.floor(Math.random() * 20)) * 6e4;
          }
        }
        const nextMerge = {
          ...payload.merge,
          armAt: new Date(nextFire).toISOString(),
          idleReconnect: { ...payload.merge?.idleReconnect ?? {}, firedAt: nextFire },
          idleRepeat: Number(idleRepeat.remaining) - 1 > 0 ? { ...idleRepeat, growthCount: (Number(idleRepeat.growthCount) || 0) + 1, remaining: Number(idleRepeat.remaining) - 1 } : void 0
        };
        const nextPayload = { ...payload, merge: nextMerge };
        await rest("push_jobs", {
          method: "POST",
          body: JSON.stringify([{
            id: `job_${crypto.randomUUID()}`,
            user_id: job.user_id,
            trigger_key: `${job.trigger_key}+`,
            kind: "timed_task",
            execute_at: new Date(nextFire + 15e3).toISOString(),
            status: "pending",
            payload: await encryptPayload(JSON.stringify(nextPayload), payloadKey)
          }])
        }).catch(() => void 0);
      }
      await finish("done", `generated, pushed ${pushed}${pushErrors.length ? `, errors: ${pushErrors.slice(0, 3).join(" | ")}` : ""}`);
    } catch (err) {
      await finish("failed", err instanceof Error ? err.message : String(err));
    }
  };
  const work = runJob();
  const edgeRuntime = globalThis.EdgeRuntime;
  if (edgeRuntime?.waitUntil) edgeRuntime.waitUntil(work);
  else await work;
  return new Response("accepted", { status: 200 });
});
