import { parseSlip, slipPrompt } from "./wallet-slip";
import {withdrawYtbIncome} from "./ytb-runtime";
import {sendLLMRequest} from "./chat-engine";
import {loadCharacters} from "./character-storage";
import {loadChatMessages,loadChatSessions,getChatMessagePreview} from "./chat-storage";
import {loadCalendarWeekPlan} from "./calendar-storage";
import {getWeekStartIso} from "./calendar-utils";
import {loadApiConfigs,loadBindingConfig,loadPresets,resolveBinding,resolveUserIdentity,loadUserIdentities} from "./settings-storage";
import {WALLET_CURRENCIES,getWalletCurrencyBalance,getWalletAccountBalance,loadWalletState,saveWalletState,getActiveUserWalletIdentityId,roundWalletMoney,exchangeWalletAmount,walletResetReceipts} from "./wallet-storage";
import {settleFixedWalletDraft} from "./wallet-fixed-rules";
import type {WalletCard,WalletCurrency,WalletState,WalletTransaction} from "./wallet-types";
type Entry = { receipt?: WalletTransaction["receipt"]; direction: "income" | "expense"; currency: WalletCurrency; amount: number; title: string; detail: string; category: string; createdAt: string; credit?: boolean; accountId?: string };
function isSafeWalletAmount(amount: number): boolean {
  return amount >= 0 && Number.isSafeInteger(Math.round(amount * 100));
}

function parseGeneratedAmount(value: unknown): number | null {
  const amount = typeof value === "number" ? value
    : typeof value === "string" && /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value.trim())
      ? Number(value.trim().replace(/,/g, ""))
      : NaN;
  return isSafeWalletAmount(amount) ? amount : null;
}

function parseWalletJson(raw: string, pattern: RegExp, error: string): unknown {
  const match = raw.match(pattern);
  if (!match) throw Error(error);
  try { return JSON.parse(match[0]); } catch { throw Error(error); }
}

function parseEntries(rows: unknown, start: number, end: number, defaultCardId: string, accountStarts?: ReadonlyMap<string, number>): Entry[] {
  if (!Array.isArray(rows)) throw Error("生成的流水格式有误，请重试。");
  return rows.slice(0, 10).flatMap((row): Entry[] => {
    if (!row || typeof row !== "object") return [];
    const r = row as Record<string, unknown>;
    const direction = r.direction === "income" || r.direction === "expense" ? r.direction : null;
    const currency = r.currency as WalletCurrency;
    const amount = parseGeneratedAmount(r.amount);
    const timestamp = Date.parse(String(r.createdAt || ""));
    const accountId = typeof r.accountId === "string" ? r.accountId.trim() || undefined : undefined;
    const credit = (accountId === "wallet_credit_card" || (!accountId && r.account === "credit")) && direction === "expense";
    const accountStart = accountStarts?.get(credit ? "wallet_credit_card" : accountId ?? defaultCardId) ?? start;
    if (!direction || !WALLET_CURRENCIES.includes(currency) || amount === null || amount <= 0 || !Number.isFinite(timestamp) || timestamp <= accountStart || timestamp > end) return [];
    const title = String(r.title || "").trim().slice(0, 100);
    if (!title) return [];
    return [{ direction, currency, amount, title, receipt: parseSlip(r.receipt), detail: String(r.detail || title).trim().slice(0, 350), category: String(r.category || (direction === "income" ? "收入" : "生活消费")).slice(0, 50), createdAt: new Date(timestamp).toISOString(), credit, accountId }];
  }).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}


export type WalletTarget={ownerId?:string;userIdentityId?:string};
const running=new Set<string>();
export function captureWalletTarget(ownerId?:string):WalletTarget{
 if(ownerId){if(!loadCharacters().some(c=>c.id===ownerId))throw Error("找不到角色。");return{ownerId};}
 const id=getActiveUserWalletIdentityId();if(!id)throw Error("请先选择用户身份。");return{userIdentityId:id};
}
const targetKey=(t:WalletTarget)=>t.ownerId?`char:${t.ownerId}`:`user:${t.userIdentityId}`;
const read=(t:WalletTarget)=>loadWalletState(t.ownerId,t.userIdentityId);
function person(t:WalletTarget){
 const c=t.ownerId?loadCharacters().find(c=>c.id===t.ownerId):null;
 const u=t.ownerId?resolveUserIdentity(t.ownerId,'checkphone'):loadUserIdentities().find(u=>u.id===t.userIdentityId);
 if(t.ownerId&&!c||!t.ownerId&&!u)throw Error("账户身份已变化，请重新打开钱包。");
 return{character:c,identity:u,text:c?`${c.name}：${c.persona}\n性格：${c.personality||''}`:`${u?.name||'用户'}：${u?.bio||''}\n职业：${u?.occupation||''}\n${u?.customSettings||''}`};
}
function apiFor(t:WalletTarget){const binding=resolveBinding(loadBindingConfig(),t.ownerId,t.ownerId?'checkphone':'chat');const list=loadApiConfigs();const api=list.find(a=>a.id===binding.apiConfigId)||list[0];if(!api)throw Error("请先设置 AI 接口。");const presets=loadPresets();return{api,preset:presets.find(p=>p.id===binding.presetId)||presets[0]||null};}
export function walletHasMeaningfulHistory(w:WalletState):boolean{
 return w.transactions.some(t=>t.id!=='wallet_initial_balance')||Object.values(w.creditDebts||{}).some(v=>(v||0)>0)||Object.values(w.currencyBalances||{}).some(v=>(v||0)>0)||(w.balance>0&&!(w.balance===10000&&w.transactions.every(t=>t.id==='wallet_initial_balance')));
}
export function settleWalletFixedRules(ownerId?:string,userIdentityId?:string,now=Date.now()):WalletState{
 const w=loadWalletState(ownerId,userIdentityId);
 if(!w.roleAssetsInitialized&&!walletHasMeaningfulHistory(w))return w;
 const next=settleFixedWalletDraft({...w,roleAssetsInitialized:true},now,roundWalletMoney);
 return JSON.stringify(next)===JSON.stringify(w)?w:saveWalletState(next,ownerId,userIdentityId);
}
function financialContext(t:WalletTarget,w:WalletState,start:number,now:number){
 const chats=loadChatSessions().filter(s=>t.ownerId?s.contactId===t.ownerId:resolveUserIdentity(s.isGroup?undefined:s.contactId,s.isGroup?'group_chat':'chat')?.id===t.userIdentityId).slice(0,3).flatMap(s=>loadChatMessages(s.id,24).filter(m=>!w.resetAt||Date.parse(m.createdAt)>=Date.parse(w.resetAt)).map(m=>getChatMessagePreview(m))).filter(Boolean).slice(-24);
 const schedules:string[]=[];
 // A reset only accepts items created in the new financial era, even if an old calendar remains.
 const owner=t.ownerId||'self',type=t.ownerId?'character' as const:'user' as const;
 for(let n=0;n<3;n++){const d=new Date(start+n*7*86400000);if(d.getTime()>now)break;const plan=loadCalendarWeekPlan(type,owner,getWeekStartIso(d));for(const item of plan?.items||[]){if(w.resetAt&&(!item.createdAt||Date.parse(item.createdAt)<Date.parse(w.resetAt)))continue;schedules.push(`${item.date} ${item.title} ${item.location}`);}}
 return{chats,schedules};
}
function matchesFixedEntry(e:Entry,w:WalletState):boolean{
 const text=`${e.title} ${e.detail} ${e.category}`.replace(/\s/g,'').toLowerCase();
 return(w.fixedRules||[]).some(r=>r.enabled&&r.currency===e.currency&&((r.kind==='income')===(e.direction==='income'))&&(text.includes(r.title.replace(/\s/g,'').toLowerCase())||(e.amount===r.amount&&/工资|薪|信托|月供|房租|还款|固定/.test(text))||(r.kind==='income'&&/工资|月薪|信托|固定收入/.test(text))||(r.kind==='debt'&&/月供|还款/.test(text))));
}
function livingPrompt(t:WalletTarget,w:WalletState,start:number,now:number,fresh:boolean){
 const p=person(t),context=fresh?{chats:[],schedules:[]}:financialContext(t,w,start,now);
 const countLimit = Math.min(10, Math.max(1, Math.ceil((now - start) / 86400000) * 2));
 const entryCount = t.ownerId && (fresh || now - start >= 3600000)
  ? `生成 1 到 ${countLimit} 条符合人设的账户流水。按各账户用途考虑合理的收入或支出，只有确实无法安排合理收支时返回空数组。`
  : `生成 0 到 ${countLimit} 条流水，允许空数组。`;
 const fixed=(w.fixedRules||[]).filter(r=>r.enabled).map(r=>`${r.title}，${r.kind}，${r.amount} ${r.currency}，每月${r.day==='last'?'月底':r.day+'日'}`).join('；');
 return `为虚构手机账户生成自然生活流水。${entryCount}每项 direction(income或expense),currency(ISO),amount(正数),title(中文),detail(中文),category(中文),createdAt(ISO),account(debit或credit)。\n${slipPrompt}\n\n唯一当前人设：${p.text}\n经济情况：${w.wealthLevel||'按当前人设推断'}；收入来源：${w.incomeSources||'按当前人设推断，不凭空发工资'}。当前设定优先，不继承其他AU的职业、资产、车型、债务或消费。${fresh?'这是新账本初始化，没有旧账或其他APP历史可供继承。':''}\n${fixed?`固定收支由程序独立结算：${fixed}。这些来源及其同义描述绝不可再次生成；不要生成补发工资、固定信托、月供或固定项目的替代流水。只补充其他有明确生活依据的收支。`:'没有固定规则，可根据当前收入来源自然生成有依据的收入及支出，不要凭空发工资。'}\n时间范围：(${new Date(start).toISOString()},${new Date(now).toISOString()}]，只补此区间。默认币种${w.primaryCurrency}，常用${(w.commonCurrencies||[]).join('、')}。${fresh ? '按返回的初始储蓄金额计算可用余额，其他币种初始余额为零。' : `现有各币余额：${WALLET_CURRENCIES.map(c=>`${c} ${getWalletCurrencyBalance(w,c)}`).join('；')}。`}不得生成付不起的支出。收入需要可靠人设依据。\n本账本允许的近期聊天：${context.chats.join('；')||'无'}；日程：${context.schedules.join('；')||'无'}。真实转账、红包、订单和平台收益另有账务，不要复刻或补单。商家、城市和消费水平符合所在地和新经济条件。${w.creditEnabled?'已开通信用卡，可有合理credit支出。':'未开通信用卡，全部debit。'}`;
}
const ROLE_ACCOUNT_DEFAULTS = [
  { id: "wallet_role_savings", title: "储蓄账户", accountKind: "savings", cardStyle: "silver", accentLabel: "储备", share: 0.2 },
  { id: "wallet_role_investment", title: "投资账户", accountKind: "investment", cardStyle: "graphite", accentLabel: "增值", share: 0.1 },
] as const;

function roleAccountPrompt(w: WalletState, start: number, now: number, fresh: boolean, accountStarts?: ReadonlyMap<string, number>) {
  const missing = ROLE_ACCOUNT_DEFAULTS.filter(account => !w.cards.some(card => card.id === account.id));
  const accounts = [...w.cards, ...missing.map(account => ({ ...account, currency: w.primaryCurrency }))]
    .map(card => {
      const currency = card.currency ?? w.primaryCurrency;
      return {
        id: card.id, title: card.title, kind: card.accountKind ?? "cash", currency,
        balance: getWalletAccountBalance(w, card.id, currency),
        after: new Date(accountStarts?.get(card.id) ?? start).toISOString(),
      };
    });
  const recent = w.transactions.filter(tx => tx.id.startsWith("living_")).slice(0, 12)
    .map(tx => ({ accountId: tx.cardId, title: tx.title }));
  const accountExamples = [
    { kind: "cash", income: "可信的外部收入", expense: "日常采购、交通或物业" },
    { kind: "savings", income: "有依据的存款利息", expense: "适用的银行费用" },
    { kind: "investment", income: "符合持仓和日期的分红、派息", expense: "有依据的托管或账户费用" },
  ];
  return [
    `账户清单（按 id 匹配；每条流水必须晚于对应账户的 after，且不晚于 ${new Date(now).toISOString()}）：${JSON.stringify(accounts)}。`,
    fresh ? "本轮可用余额以即将返回的 baseAmount 为准；账户清单中的零余额是初始化前的状态。" : "",
    `单条流水格式示例字段为 accountId、direction、currency、amount、title、detail、category、createdAt。分类参考：${JSON.stringify(accountExamples)}。`,
    "逐个考虑账户。储蓄和投资有合适记录时，各优先写一条，再补日常账户。只在确实没有相符事件时省略该账户，禁止为了凑数把日用品放进投资账户，或生成未配对的账户间划转。",
    recent.length ? `最近已入账的生成流水：${JSON.stringify(recent)}。不要重复这些交易。` : "",
    missing.length
      ? `新增账户 ID：${missing.map(account => account.id).join("、")}。可在 accounts 数组为这些 ID 提供 title、bankLabel、lastFour、note。程序会按现有余额分配初始资金，不能在 accounts 生成新余额，也不要把分配写成收入。`
      : "沿用当前账户及其 ID，不修改账户资料。",
    `每条 entries 必填 accountId，限清单或已开通的信用卡 ID。新账户用 ${w.primaryCurrency}。`,
    w.creditEnabled
      ? `信用卡消费使用 wallet_credit_card，仅支持支出，晚于 ${new Date(accountStarts?.get("wallet_credit_card") ?? start).toISOString()}。`
      : "未开通信用卡，不产生信用流水。",
  ].join("\n");
}

function prepareRoleAccounts(w: WalletState, suggestions: unknown, now: number, reset = false): WalletState {
  const rows = Array.isArray(suggestions) ? suggestions : [];
  const currency = w.primaryCurrency;
  const available = getWalletAccountBalance(w, w.defaultCardId, currency);
  const time = new Date(now).toISOString();
  const cards = w.cards.map(card => card.id === w.defaultCardId && !card.accountKind
    ? { ...card, accountKind: "cash" as const, title: card.title === "储蓄卡" ? "日常账户" : card.title }
    : card);
  for (const { share, ...account } of ROLE_ACCOUNT_DEFAULTS) {
    const existing = cards.findIndex(card => card.id === account.id);
    if (existing !== -1) {
      if (reset && cards[existing].currency === currency) cards[existing] = { ...cards[existing], balance: roundWalletMoney(available * share, currency) };
      continue;
    }
    const row = rows.find(item => item && typeof item === "object" && item.id === account.id);
    const text = (value: unknown, length: number) => typeof value === "string" ? value.trim().slice(0, length) : "";
    const lastFour = text(row?.lastFour, 8);
    const card: WalletCard = {
      ...account, currency,
      title: text(row?.title, 80) || account.title,
      bankLabel: text(row?.bankLabel, 80) || w.cards[0].bankLabel,
      maskedNumber: /^\d{4}$/.test(lastFour) ? lastFour : "",
      note: text(row?.note, 240),
      balance: roundWalletMoney(available * share, currency),
      createdAt: time, updatedAt: time,
    };
    cards.push(card);
  }
  return { ...w, cards };
}

function walletSectionPrompt(t: WalletTarget, w: WalletState, start: number, now: number, fresh: boolean, isCooldown = false, accountStarts?: ReadonlyMap<string, number>) {
  return [
    livingPrompt(t, w, start, now, fresh),
    t.ownerId ? roleAccountPrompt(w, start, now, fresh, accountStarts) : "",
    `只输出单个 JSON 对象，字段为 ${fresh ? "baseAmount、" : ""}${t.ownerId ? "accounts、" : ""}entries。没有新流水时仍保留 entries: []；首次初始化也必须给出金额。`,
    fresh
      ? `另给出 baseAmount 字段。按当前人设用 ${w.primaryCurrency} 建议非负初始储蓄。采用当前设定明确给出的金额，信息模糊时保守估计。只写完整数字，不附加单位。初始储蓄不另写为流水，也不提前计入待结算的固定收支。`
      : "沿用现在的余额，不写 baseAmount。",
    isCooldown ? "最近已有流水成功入账，entries 返回空数组。" : "",
  ].filter(Boolean).join("\n");
}

function parseWalletSection(raw: string, fresh = false) {
  const body = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  if (body.startsWith("[")) {
    if (fresh) throw Error("模型未返回初始储蓄金额，原账本已保留。");
    return { entries: parseWalletJson(body, /^\[[\s\S]*\]$/, "生成的流水格式有误，请重试。"), baseAmount: undefined, accounts: undefined };
  }
  if (!body) throw Error("模型未返回资产内容，原账本已保留。");
  const result = parseWalletJson(raw, /\{[\s\S]*\}/, "生成的资产格式有误，请重试。") as { baseAmount?: unknown; entries?: unknown; accounts?: unknown };
  if (!Array.isArray(result.entries)) throw Error("生成的流水格式有误，请重试。");
  return result;
}

function withOpeningBalance(w: WalletState, value: unknown): WalletState {
  const amount = parseGeneratedAmount(value);
  if (amount === null) throw Error("初始储蓄金额无效，请重试。");
  const currency = w.primaryCurrency;
  const balance = roundWalletMoney(amount, currency);
  return {
    ...w,
    balance: currency === "CNY" ? balance : 0,
    currencyBalances: currency === "CNY" ? {} : { [currency]: balance },
    transactions: [],
    roleAssetsInitialized: true,
  };
}

async function requestWalletGeneration(t: WalletTarget, w: WalletState, start: number, now: number, fresh: boolean, isCooldown = false, accountStarts?: ReadonlyMap<string, number>, logAppId?: "checkphone_assets") {
  const p = person(t), { api, preset } = apiFor(t);
  const section = fresh || Boolean(t.ownerId);
  const prompt = section ? walletSectionPrompt(t, w, start, now, fresh, isCooldown, accountStarts) : livingPrompt(t, w, start, now, false);
  const raw = await sendLLMRequest(api, preset, [
    { role: "system", content: prompt },
    { role: "user", content: fresh ? "一次给出初始储蓄金额与新流水。" : section ? "按指定账户 ID 返回新流水 JSON 对象。" : "给出这个账户的新流水 JSON 数组。" },
  ], [], { characterName: p.character?.name, userName: p.identity?.name }, { skipOutputRegex: true, appId: "wallet_living", logAppId });
  return section
    ? parseWalletSection(raw, fresh)
    : { baseAmount: undefined, accounts: undefined, entries: parseWalletJson(raw, /\[[\s\S]*\]/, "生成的流水格式有误，请重试。") };
}

async function baseProposal(t:WalletTarget,w:WalletState,blind:boolean){
 const p=person(t),{api}=apiFor(t);
 const raw=await sendLLMRequest(api,null,[{role:'system',content:`依据当前人设建议初始储蓄金额，只返回JSON {"currency":"${w.primaryCurrency}","amount":数字,"explanation":"中文理由"}。金额必须合理、非负，信息模糊时保守估计。这是${blind?'隐蔽初始化':'供审核的建议'}，不是收入流水；不使用旧AU历史，不把本次尚未结算的固定收支提前计入。人设：${p.text}。经济情况：${w.wealthLevel||'未设置'}；收入来源：${w.incomeSources||'未设置'}。`},{role:'user',content:'给出建议基础金额。'}],[],{characterName:p.character?.name,userName:p.identity?.name},{skipOutputRegex:true,appId:'wallet_base'});
 const out = parseWalletJson(raw, /\{[\s\S]*\}/, "无法解析建议金额，请重试。") as { amount?: unknown; explanation?: unknown };
 const amount = parseGeneratedAmount(out.amount);
 if (amount === null) throw Error("建议金额无效，请重试。");
 return { currency: w.primaryCurrency, amount: roundWalletMoney(amount, w.primaryCurrency), explanation: String(out.explanation || "根据当前人设建议。").slice(0, 180) };
}
export async function suggestWalletBase(ownerId?:string,blind=false,userIdentityId?:string){return baseProposal(userIdentityId?{userIdentityId}:captureWalletTarget(ownerId),loadWalletState(ownerId,userIdentityId),blind);}
function applyLiving(w:WalletState,entries:Entry[],now:number){
 const s = { ...w, currencyBalances: { ...w.currencyBalances }, creditDebts: { ...w.creditDebts }, transactions: [...w.transactions] };
 let count = 0, skipped = 0;
 for (const [index, entry] of entries.entries()) {
  if (entry.credit && !s.creditEnabled) { skipped++; continue; }
  const credit = entry.credit;
  const cardId = credit ? "wallet_credit_card" : entry.accountId || s.defaultCardId;
  const card = s.cards.find(item => item.id === cardId);
  if (!credit && (!card || (card.currency && card.id !== s.defaultCardId && card.currency !== entry.currency))) { skipped++; continue; }
  let currency = entry.currency;
  let amount = roundWalletMoney(entry.amount, currency);
  if (entry.direction === "income" && s.autoConvertReceived && cardId === s.defaultCardId) {
   currency = s.primaryCurrency;
   amount = exchangeWalletAmount(amount, entry.currency, currency);
  }
  const change = entry.direction === "income" || credit ? amount : -amount;
  const total = getWalletCurrencyBalance(s, currency);
  const before = credit ? s.creditDebts[currency] || 0 : getWalletAccountBalance(s, cardId, currency);
  if (amount <= 0 || !isSafeWalletAmount(before + change) || (!credit && !isSafeWalletAmount(total + change))) { skipped++; continue; }
  const after = roundWalletMoney(before + change, currency);
  if (credit) s.creditDebts[currency] = after;
  else {
   const totalAfter = roundWalletMoney(total + change, currency);
   if (currency === "CNY") s.balance = totalAfter;
   else s.currencyBalances[currency] = totalAfter;
   if (cardId !== s.defaultCardId) s.cards = s.cards.map(item => item.id === cardId ? { ...item, balance: after } : item);
  }
  const tx: WalletTransaction = { id: `living_${now}_${index}_${Math.random().toString(36).slice(2, 7)}`, cardId, accountType: "card", title: entry.title, detail: entry.detail, receipt: entry.receipt, category: entry.category, amount: change, currency, credit: credit || undefined, kind: entry.direction === "income" ? "transfer_in" : "payment", createdAt: entry.createdAt, source: "generated", balanceAfter: after };
  s.transactions.unshift(tx);
  count++;
 }
 return{state:s,count,skipped};
}
function walletRefreshWindow(w: WalletState, now: number, role: boolean) {
  const weekAgo = now - 7 * 86400000;
  const last = Date.parse(w.lastLivingRefreshAt ?? "");
  const validLast = Number.isFinite(last) && last <= now;
  if (!role) {
    const start = validLast ? last : weekAgo;
    return { start, isCooldown: now - start < 60000, accountStarts: undefined };
  }

  // Older versions advanced the refresh date even when nothing was accepted.
  const accountStarts = new Map(
    [...w.cards.map(card => card.id), ...ROLE_ACCOUNT_DEFAULTS.map(card => card.id), ...(w.creditEnabled ? ["wallet_credit_card"] : [])]
      .map(id => [id, weekAgo]),
  );
  let populatedLastRefresh = false;
  const lastRequestPrefix = `living_${last}_`;
  for (const tx of w.transactions) {
    if (tx.source !== "generated" || !tx.id.startsWith("living_")) continue;
    const time = Date.parse(tx.createdAt);
    const previous = accountStarts.get(tx.cardId);
    if (previous !== undefined && time <= now && time > previous) accountStarts.set(tx.cardId, time);
    if (validLast && tx.id.startsWith(lastRequestPrefix)) populatedLastRefresh = true;
  }
  const start = Math.min(...accountStarts.values());
  return { start, isCooldown: populatedLastRefresh && now - last < 60000, accountStarts };
}

function assertUnchanged(t:WalletTarget,snapshot:string,persona:string){if(JSON.stringify(read(t))!==snapshot||person(t).text!==persona)throw Error('生成期间账户、设定或交易已变化，未覆盖已有钱包，请重试。');}
export async function refreshWalletLiving(ownerId?:string, logAppId?: "checkphone_assets"):Promise<{count:number;skipped:number}>{
 const t=captureWalletTarget(ownerId),key=targetKey(t);if(running.has(key))throw Error('该账户正在生成，请稍后重试。');running.add(key);
 try{
  withdrawYtbIncome(t.ownerId,t.userIdentityId);
  const original = read(t), snapshot = JSON.stringify(original), persona = person(t).text, now = Date.now();
  const fresh = !original.roleAssetsInitialized && !walletHasMeaningfulHistory(original);
  const { start, isCooldown, accountStarts } = walletRefreshWindow(original, now, Boolean(t.ownerId));
  let draft: WalletState = { ...original, roleAssetsInitialized: true };
  if (!fresh) draft = settleFixedWalletDraft(draft, now, roundWalletMoney);
  const needsAccounts = t.ownerId && ROLE_ACCOUNT_DEFAULTS.some(account => !draft.cards.some(card => card.id === account.id));
  const generation = fresh || needsAccounts || !isCooldown ? await requestWalletGeneration(t, draft, start, now, fresh, isCooldown, accountStarts, logAppId) : null;
  if (fresh && generation) draft = settleFixedWalletDraft(withOpeningBalance(draft, generation.baseAmount), now, roundWalletMoney);
  if (t.ownerId && generation) draft = prepareRoleAccounts(draft, generation.accounts, now);
  assertUnchanged(t, snapshot, persona);
  if (isCooldown || !generation) {
    if (JSON.stringify(draft) !== snapshot) saveWalletState(draft, t.ownerId, t.userIdentityId);
    return { count: 0, skipped: 0 };
  }
  const entries = parseEntries(generation.entries, start, now, draft.defaultCardId, accountStarts).filter(entry => !matchesFixedEntry(entry, draft));
  const applied = applyLiving(draft, entries, now);
  saveWalletState({ ...settleFixedWalletDraft(applied.state, now, roundWalletMoney), lastLivingRefreshAt: applied.count ? new Date(now).toISOString() : original.lastLivingRefreshAt }, t.ownerId, t.userIdentityId);
  return { count: applied.count, skipped: applied.skipped };
 }finally{running.delete(key);}
}
/** Prepare a wallet section for a shared completion, then apply it against the same ledger revision. */
export function prepareCheckPhoneWalletBatch(ownerId: string) {
  const target = captureWalletTarget(ownerId);
  if (running.has(targetKey(target))) throw Error("该账户正在生成，请稍后重试。");
  const original = read(target);
  const snapshot = JSON.stringify(original);
  const persona = person(target).text;
  const now = Date.now();
  const { start, isCooldown, accountStarts } = walletRefreshWindow(original, now, true);
  const fresh = !original.roleAssetsInitialized && !walletHasMeaningfulHistory(original);
  const prompt = walletSectionPrompt(target, original, start, now, fresh, isCooldown, accountStarts);
  return {
    prompt,
    apply(section: string) {
      if (running.has(targetKey(target))) throw Error("该账户正在生成，请稍后重试。");
      assertUnchanged(target, snapshot, persona);
      const result = parseWalletSection(section, fresh);
      let draft = fresh ? withOpeningBalance(original, result.baseAmount) : { ...original, roleAssetsInitialized: true };
      draft = prepareRoleAccounts(settleFixedWalletDraft(draft, now, roundWalletMoney), result.accounts, now);
      const entries = isCooldown ? [] : parseEntries(result.entries, start, now, draft.defaultCardId, accountStarts).filter(entry => !matchesFixedEntry(entry, draft));
      const applied = applyLiving(draft, entries, now);
      saveWalletState({ ...settleFixedWalletDraft(applied.state, now, roundWalletMoney), lastLivingRefreshAt: applied.count ? new Date(now).toISOString() : original.lastLivingRefreshAt }, ownerId);
      return applied.skipped ? `资产：${applied.skipped} 条流水的账户、币种或余额不符合要求` : undefined;
    },
  };
}

export async function resetWalletAccount(t:WalletTarget):Promise<WalletState>{
 const key=targetKey(t);if(running.has(key))throw Error('该账户正在生成，请稍后重试。');running.add(key);
 try{
  const old=read(t),snapshot=JSON.stringify(old),persona=person(t).text,now=Date.now(),epoch=`wallet_${now}_${Math.random().toString(36).slice(2,9)}`;
  const blocked=new Set(old.blockedMessageIds||[]);
  for(const session of loadChatSessions().filter(s=>t.ownerId?(s.contactId===t.ownerId||!!s.isGroup&&!!s.participantIds?.includes(t.ownerId)):resolveUserIdentity(s.isGroup?undefined:s.contactId,s.isGroup?'group_chat':'chat')?.id===t.userIdentityId))for(const m of loadChatMessages(session.id))if(Date.parse(m.createdAt)<=now)blocked.add(m.id);
  let draft:WalletState={...old,financeEpoch:epoch,resetAt:new Date(now).toISOString(),balance:0,currencyBalances:{},cards:old.cards.map(c=>({...c,balance:0})),transactions:[],creditDebts:{},fixedSettlements:{},fixedDebtBalances:Object.fromEntries((old.fixedRules||[]).filter(r=>r.kind==='debt'&&r.debtTarget==='loan').map(r=>[r.id,r.principal||0])),lastLivingRefreshAt:undefined,roleAssetsInitialized:false,processedReferences:walletResetReceipts(old),blockedMessageIds:[...blocked]};
  const start = now - 7 * 86400000;
  const generation = await requestWalletGeneration(t, draft, start, now, true);
  draft = settleFixedWalletDraft(withOpeningBalance(draft, generation.baseAmount), now, roundWalletMoney);
  if (t.ownerId) draft = prepareRoleAccounts(draft, generation.accounts, now, true);
  const entries = parseEntries(generation.entries, start, now, draft.defaultCardId).filter(entry => !matchesFixedEntry(entry, draft));
  const applied = applyLiving(draft, entries, now);
  assertUnchanged(t, snapshot, persona);
  return saveWalletState({...settleFixedWalletDraft(applied.state,now,roundWalletMoney),lastLivingRefreshAt: applied.count ? new Date(now).toISOString() : undefined},t.ownerId,t.userIdentityId,true);
 }finally{running.delete(key);}
}
