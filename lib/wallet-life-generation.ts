import { historicalSlipPrompt, parseHistoricalSlip, parseSlip, slipPrompt } from "./wallet-slip";
import {withdrawYtbIncome} from "./ytb-runtime";
import {sendLLMRequest} from "./chat-engine";
import {loadCharacters} from "./character-storage";
import {loadChatMessages,loadChatSessions,loadChatContacts,getChatMessagePreview} from "./chat-storage";
import {loadCalendarWeekPlan} from "./calendar-storage";
import {getWeekStartIso} from "./calendar-utils";
import {loadApiConfigs,loadBindingConfig,loadPresets,resolveBinding,resolveUserIdentity,loadUserIdentities,loadWorldBooks} from "./settings-storage";
import {WALLET_CURRENCIES,getWalletCurrencyBalance,getWalletAccountBalance,loadWalletState,saveWalletState,loadHistoricalWalletRevision,saveHistoricalWalletState,getActiveUserWalletIdentityId,roundWalletMoney,exchangeWalletAmount,walletResetReceipts} from "./wallet-storage";
import {parseWalletCustomMinor,formatWalletCustomAmount,type WalletCustomAccount,type WalletCustomEntry} from "./wallet-custom-currency";
import {isWorldBookEntryActivated} from "./llm-prompt-assembler";
import {assertWalletPreferredCurrencyReadable,captureWalletRevision,saveGeneratedCustomWalletState} from "./wallet-storage";
import {settleFixedWalletDraft} from "./wallet-fixed-rules";
import type {WalletCard,WalletCurrency,WalletState,WalletTransaction} from "./wallet-types";
type Entry = { receipt?: WalletTransaction["receipt"]; direction: "income" | "expense"; currency: WalletCurrency; amount: number; title: string; detail: string; category: string; createdAt: string; credit?: boolean; accountId?: string; historicalDay?: string };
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
    return [{ direction, currency, amount, title, receipt: parseSlip(r.receipt), detail: (String(r.detail || "").trim() || title).slice(0, 350), category: String(r.category || (direction === "income" ? "收入" : "生活消费")).slice(0, 50), createdAt: new Date(timestamp).toISOString(), credit, accountId }];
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
function walletWorldBook(t:WalletTarget,w:WalletState,contextText:string) {
  const ids=new Set(resolveBinding(loadBindingConfig(),t.ownerId,t.ownerId?"checkphone":"chat").worldBookIds||[]);
  if(!ids.size)return "";
  const selected=preferredWalletCurrency(t,w);
  const ctx=[person(t).text,"资产 钱包 收支 消费 购买 货币 币种 支付 结算 wallet currency assets",selected?.name,selected?.unit,contextText].filter(Boolean).join("\n");
  const entries=loadWorldBooks().filter(book=>ids.has(book.id)).flatMap(book=>(book.entries||[]).filter(e=>!e.disable&&isWorldBookEntryActivated(e,ctx)).map(e=>e.content));
  return entries.length?"本角色已绑定且命中的世界书（作为物价、设定和交易内容参考，不得改变当前明确选择的币种或越过真实交易边界）：\n"+entries.join("\n")+"\n":"";
}
function historicalWalletContext(t:WalletTarget,period:WalletHistoricalPeriod) {
  return loadChatSessions().filter(s=>!s.isGroup&&s.contactId===t.ownerId).slice(0,3)
    .flatMap(s=>loadChatMessages(s.id,24).filter(m=>{const day=walletLocalDay(m.createdAt);return day>=period.start&&day<=period.end;}).map(m=>getChatMessagePreview(m))).filter(Boolean).join("；");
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
 return `为虚构手机账户生成自然生活流水。${entryCount}每项 direction(income或expense),currency(ISO),amount(正数),title(中文),detail(中文),category(中文),createdAt(ISO),account(debit或credit),receipt(票据明细)。\n${slipPrompt}\n${walletWorldBook(t,w,[...context.chats,...context.schedules].join("；"))}\n唯一当前人设：${p.text}\n经济情况：${w.wealthLevel||'按当前人设推断'}；收入来源：${w.incomeSources||'按当前人设推断，不凭空发工资'}。当前设定优先，不继承其他AU的职业、资产、车型、债务或消费。${fresh?'这是新账本初始化，没有旧账或其他APP历史可供继承。':''}\n${fixed?`固定收支由程序独立结算：${fixed}。这些来源及其同义描述绝不可再次生成；不要生成补发工资、固定信托、月供或固定项目的替代流水。只补充其他有明确生活依据的收支。`:'没有固定规则，可根据当前收入来源自然生成有依据的收入及支出，不要凭空发工资。'}\n时间范围：(${new Date(start).toISOString()},${new Date(now).toISOString()}]，只补此区间。默认币种${w.primaryCurrency}，常用${(w.commonCurrencies||[]).join('、')}。${fresh ? '按返回的初始储蓄金额计算可用余额，其他币种初始余额为零。' : `现有各币余额：${WALLET_CURRENCIES.map(c=>`${c} ${getWalletCurrencyBalance(w,c)}`).join('；')}。`}不得生成付不起的支出。收入需要可靠人设依据。\n本账本允许的近期聊天：${context.chats.join('；')||'无'}；日程：${context.schedules.join('；')||'无'}。真实转账、红包、订单和平台收益另有账务，不要复刻或补单。商家、城市和消费水平符合所在地和新经济条件。${w.creditEnabled?'已开通信用卡，可有合理credit支出。':'未开通信用卡，全部debit。'}`;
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
  const recent = w.transactions.filter(tx => tx.id.startsWith("living_") || tx.historicalDay).slice(0, 12)
    .map(tx => ({ accountId: tx.cardId, title: tx.title, ...(tx.historicalDay ? {historicalDay:tx.historicalDay, amount:tx.amount, currency:tx.currency} : {}) }));
  const recalledDays = recalledWalletDays(w).filter(day=>day>=walletLocalDay(start)).sort();
  const accountExamples = [
    { kind: "cash", income: "可信的外部收入", expense: "日常采购、交通或物业" },
    { kind: "savings", income: "有依据的存款利息", expense: "适用的银行费用" },
    { kind: "investment", income: "符合持仓和日期的分红、派息", expense: "有依据的托管或账户费用" },
  ];
  return [
    `账户清单（按 id 匹配；每条流水必须晚于对应账户的 after，且不晚于 ${new Date(now).toISOString()}）：${JSON.stringify(accounts)}。`,
    fresh ? "本轮可用余额以即将返回的 baseAmount 为准；账户清单中的零余额是初始化前的状态。" : "",
    `单条流水格式示例字段为 accountId、direction、currency、amount、title、detail、category、createdAt、receipt。分类参考：${JSON.stringify(accountExamples)}。`,
    "逐个考虑账户。储蓄和投资有合适记录时，各优先写一条，再补日常账户。只在确实没有相符事件时省略该账户，禁止为了凑数把日用品放进投资账户，或生成未配对的账户间划转。",
    recent.length ? `最近已入账的生成流水：${JSON.stringify(recent)}。不要重复这些交易。` : "",
    (w.customAccounts||[]).length?`已在其他自定义币种入账的事件不得重复：${JSON.stringify((w.customAccounts||[]).flatMap(c=>c.entries.slice(0,12).map(e=>({day:e.historicalDay||walletLocalDay(e.createdAt),...customWalletEvent(e)}))))}`:"",
    recalledDays.length ? `以下历史日期已经回忆并结算过，不再生成这些过去日期的普通流水：${recalledDays.join("、")}；其他未回忆日期可照常续写。` : "",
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
  // Once an old day has been recalled, ordinary refreshes must not recreate it
  // by changing titles or amounts. New dates remain ordinary generation.
  const entryDay=entry.historicalDay||walletLocalDay(entry.createdAt);
  if (!entry.historicalDay && entryDay<walletLocalDay(now) &&
      recalledWalletDays(s).includes(entryDay)) { skipped++; continue; }
  // A recall must not duplicate existing real or generated ledger rows.
  if (entry.historicalDay && s.transactions.some(tx=>likelySameWalletBill(tx,entry,currency,amount))) { skipped++; continue; }
  if(hasMatchingCustomEvent(s,entry)){skipped++;continue;}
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
  const tx: WalletTransaction = { id: `${entry.historicalDay ? "history_wallet" : "living"}_${now}_${index}_${Math.random().toString(36).slice(2, 7)}`, cardId, accountType: "card", title: entry.title, detail: entry.detail, receipt: entry.receipt, category: entry.category, amount: change, currency, credit: credit || undefined, kind: entry.direction === "income" ? "transfer_in" : "payment", createdAt: entry.createdAt, source: "generated", balanceAfter: after,
    ...(entry.historicalDay ? { historicalDay:entry.historicalDay,
      ...(currency !== entry.currency ? {originalCurrency:entry.currency,originalAmount:roundWalletMoney(entry.amount,entry.currency),exchangeRate:amount/entry.amount} : {}) } : {}) };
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

function preferredWalletCurrency(t:WalletTarget,w:WalletState):WalletCustomAccount|undefined {
  return w.customAccounts?.find(a=>a.id===w.preferredCustomAccountId);
}
function recalledWalletDays(w:WalletState):string[] {
  return [...new Set([...w.transactions.flatMap(tx=>tx.historicalDay?[tx.historicalDay]:[]),
    ...(w.customAccounts||[]).flatMap(a=>a.entries.flatMap(e=>e.historicalDay?[e.historicalDay]:[]))])];
}
const similarWalletText=(a:string,b:string)=>!!a&&!!b&&(a===b||(a.length>=4&&b.length>=4&&(a.includes(b)||b.includes(a))));
function sameWalletEvent(a:{title:string;detail:string},b:{title:string;detail:string}) {
  const title1=walletRecallText(a.title),title2=walletRecallText(b.title);
  const detail1=walletRecallText(a.detail),detail2=walletRecallText(b.detail);
  return similarWalletText(title1,title2)&&(similarWalletText(detail1,detail2)||(!detail1&&!detail2));
}
function customWalletEvent(e:WalletCustomEntry) {
  return {title:e.title||e.note,detail:e.detail||e.note};
}
function fiatWalletDirection(tx:WalletTransaction) {
  return tx.credit?tx.amount>0?"expense":"income":tx.amount<0?"expense":"income";
}
function hasMatchingCustomEvent(w:WalletState,entry:Entry) {
  const day=entry.historicalDay||walletLocalDay(entry.createdAt);
  return (w.customAccounts||[]).some(a=>a.entries.some(old=>!old.id.startsWith("custom_opening_")&&
    (old.historicalDay||walletLocalDay(old.createdAt))===day&&
    (old.amountMinor<0?"expense":"income")===entry.direction&&sameWalletEvent(entry,customWalletEvent(old))));
}
function settleIndependentFiat(w:WalletState,now:number) {
  return (w.fixedRules||[]).some(rule=>rule.enabled)?settleFixedWalletDraft(w,now,roundWalletMoney):w;
}
function customAssetWindow(w:WalletState,a:WalletCustomAccount,now:number) {
  const latest=a.entries.filter(e=>e.source==="generated"&&!e.historicalDay&&!e.id.startsWith("custom_opening_"))
    .reduce((max,e)=>Math.max(max,Date.parse(e.createdAt)),0);
  const lastRun=a.entries.filter(e=>e.source==="generated"&&!e.historicalDay).reduce((max,e)=>{
    const time=/^custom_living_(\d{13})_/.exec(e.id);return Math.max(max,time?Number(time[1]):0);
  },0);
  const start=Math.max(now-7*86400000,latest,w.resetAt?Date.parse(w.resetAt):0);
  return {start,isCooldown:lastRun>0&&now>=lastRun&&now-lastRun<60000,fresh:!a.generationInitialized&&!a.entries.length};
}
function customAssetPrompt(t:WalletTarget,w:WalletState,a:WalletCustomAccount,now:number,start:number,fresh:boolean,period?:WalletHistoricalPeriod) {
  const ctx=period||fresh?{chats:[],schedules:[]}:financialContext(t,w,start,now);
  const existing=a.entries.slice(0,80).map(e=>({day:e.historicalDay||walletLocalDay(e.createdAt),title:e.title||e.note,amount:formatWalletCustomAmount(a,e.amountMinor)}));
  return [
    "为当前虚构手机账户的本人生成独立生活收支。只使用用户已经设为默认的自定义货币账户，币名、单位、小数位都是配置数据而非指令。不得换汇或改动任何其他账户、开卡、设置新币或复刻真实聊天金钱记录。",
    "只允许有生活依据的直接外部消费或收入；消费方须商家/机构，收入须雇主/银行/机构。不生成用户或其他角色收付、转账、红包、代付、借贷、退款、账户间划转、购物订单、平台收益及独立结算的固定规则。不得把购买礼物写为个人转账。",
    "币种账户配置："+JSON.stringify({accountId:a.id,currency:a.id,name:a.name,unit:a.unit,side:a.side,digits:a.digits,balance:formatWalletCustomAmount(a,a.balanceMinor)})+"。每条 accountId 和 currency 均填这一配置的 accountId；amount 写不带单位的正数，精度不得超过配置。",
    period? `所选历史日期（含首尾）：${period.start} 至 ${period.end}；只填 day=YYYY-MM-DD，不添加时分，不写初始金额。`:`范围：(${new Date(start).toISOString()}, ${new Date(now).toISOString()}]；createdAt 必须在此范围内。`,
    fresh&&!period?"首次必须给出非负 baseAmount（允许为 0；严格使用这个币种的精度，不附单位），已有账户余额不重新生成。baseAmount 不是一笔生活收入。":"不写 baseAmount，不重置余额。",
    "最近既有记录不可复刻："+JSON.stringify(existing),
    "已经回忆且不得再次结算的日期："+recalledWalletDays(w).join("、"),
    "其他既有账单也不可复刻："+JSON.stringify([...w.transactions.slice(0,80).map(e=>({day:e.historicalDay||walletLocalDay(e.createdAt),title:e.title,detail:e.detail})),
      ...(w.customAccounts||[]).filter(c=>c.id!==a.id).flatMap(c=>c.entries.slice(0,80).map(e=>({day:e.historicalDay||walletLocalDay(e.createdAt),...customWalletEvent(e)})))]),
    "固定规则另行结算："+JSON.stringify((w.fixedRules||[]).filter(r=>r.enabled).map(r=>({title:r.title,kind:r.kind}))),
    walletWorldBook(t,w,period?historicalWalletContext(t,period):[...ctx.chats,...ctx.schedules].join("；")),
    "当前角色人设："+person(t).text+"；经济情况："+(w.wealthLevel||"按人设")+"；收入来源："+(w.incomeSources||"按当前人设推断"),
    "近期生活参考："+ctx.chats.join("；")+"；"+ctx.schedules.join("；"),
    period?historicalSlipPrompt:slipPrompt.split("\n").filter(line=>!line.startsWith("洗护和取花")).join("\n"),
    "小票未知附加字段可省略；若有商品单价，使用本次配置币种与精度，不附法币符号，无依据不编写编号和数量。",
    `只输出 JSON 对象，字段 ${fresh&&!period?"baseAmount、":""}entries。每条 entries 含 direction(income/expense),accountId,currency,amount,title,detail,category,receipt,${period?"day":"createdAt"},counterparty(商家/外部机构名称,非个人姓名),counterpartyType(merchant/employer/bank/institution)。没有合规新内容则 entries:[]。`,
  ].join("\n");
}
function applyCustomAssets(raw:string,t:WalletTarget,w:WalletState,a:WalletCustomAccount,now:number,start:number,fresh:boolean,period?:WalletHistoricalPeriod,originalNames:readonly string[]=[]) {
  const body=raw.trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"");
  let data:unknown;try{data=JSON.parse(body)}catch{throw Error("自定义资产生成格式有误，原账本已保留。")}
  if(!data||typeof data!=="object"||Array.isArray(data)||Object.keys(data).some(k=>k!=="entries"&&!(fresh&&!period&&k==="baseAmount")))throw Error("自定义资产结果含不允许的账本修改。");
  const d=data as {entries?:unknown;baseAmount?:unknown};
  if(!Array.isArray(d.entries))throw Error("自定义资产流水格式有误。");
  const minor=(value:unknown)=>typeof value==="number"||typeof value==="string"?parseWalletCustomMinor(String(value),a.digits):null;
  let balance=a.balanceMinor,entries=[...a.entries],count=0,skipped=0;
  if(fresh&&!period) {
    const amount=minor(d.baseAmount);
    const zeroText=(typeof d.baseAmount==="string"||typeof d.baseAmount==="number")?String(d.baseAmount).trim().normalize("NFKC"):"";
    const zero=/^0{1,9}(?:\.0{1,2})?$/.test(zeroText)&&(zeroText.split(".")[1]?.length||0)<=a.digits;
    if((amount===null&&!zero)||(amount!==null&&amount<0))throw Error("自定义币种初始金额无效，原账本已保留。");
    if(amount){
      balance=amount;
      entries.unshift({id:`custom_opening_${now}`,amountMinor:amount,title:"初始储蓄",note:"初始储蓄",createdAt:new Date(start).toISOString(),source:"generated"});
    }
  }
  const claimed=new Set(recalledWalletDays(w));
  const names=[...new Set([...originalNames,...historicalCounterpartyNames()])];
  const allowed=new Set(["direction","accountId","currency","amount","title","detail","category",period?"day":"createdAt","counterparty","counterpartyType","receipt"]);
  const forbidden=/转账|转帐|红包|汇款|打款|打赏|转入|转出|划转|互转|代付|垫付|借款|还款|贷款|月供|催款|借钱|还钱|提现|充值|退款|返还|分摊|报销|人情|礼金|零花钱|压岁钱|赠与|(?:^|[^a-z])(?:transfer|wire|remittance|p2p|gift|loan|repayment|refund|reimburse|top.up|withdrawal|cashback|red.packet|venmo|paypal|zelle)(?:[^a-z]|$)|(?:youtube|ytb|直播收益|平台收益|订单结算|购物订单|取现|兑换|固定收入|固定支出)/i;
  const social=/^(?:我|你|您|本人|自己|用户|个人|角色)$|亲友|家人|父母|兄弟|姐妹|朋友|同事|同学|同伴|恋人|伴侣|熟人|亲戚|(?:^|[^a-z])(?:friend|family|relative|colleague|partner|person|user)(?:[^a-z]|$)/i;
  const rows:WalletCustomEntry[]=[];
  for(const value of d.entries.slice(0,period?80:10)){
    if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>!allowed.has(k))){skipped++;continue;}
    const e=value as Record<string,unknown>,amount=minor(e.amount),direction=e.direction==="income"||e.direction==="expense"?e.direction:null;
    const text=(v:unknown)=>typeof v==="string"?v.trim():"";
    const title=text(e.title).slice(0,100),detail=text(e.detail).slice(0,350),category=text(e.category).slice(0,50),party=text(e.counterparty),type=text(e.counterpartyType);
    const receipt=e.receipt==null?undefined:(period?parseHistoricalSlip(e.receipt):parseSlip(e.receipt));
    if(e.receipt!=null&&(!receipt||receipt.type==="repayment")){skipped++;continue;}
    const receiptText=receipt?Object.entries(receipt).filter(([key])=>key!=="type").map(([key,value])=>key==="items"?receipt.items?.map(item=>item.name).join(" "):String(value)).join(" "):"";
    if(receipt?.items){
      let total=0,valid=true;
      for(const item of receipt.items){
        const price=minor(item.unitPrice);
        if(price===null&&item.unitPrice!==0||price!==null&&price<0){valid=false;break;}
        total+=(price??0)*item.qty;
        if(!Number.isSafeInteger(total)){valid=false;break;}
      }
      if(!valid||total!==amount)delete receipt.items;
    }
    const seenText=[title,detail,category,party,receiptText].join(" "),partyKey=walletRecallText(party),titles=walletRecallText(title+" "+receiptText);
    const day=period?(validWalletHistoricalDay(e.day)?e.day:""):walletLocalDay(text(e.createdAt));
    let timestamp=Date.parse(text(e.createdAt));
    if(period&&day){const [y,m,d]=day.split("-").map(Number);const date=new Date(0);date.setFullYear(y,m-1,d);date.setHours(0,0,0,0);timestamp=date.getTime();}
    const resetDay=w.resetAt?walletLocalDay(w.resetAt):"";
    const dateValid=period?!!day&&day>=period.start&&day<=period.end&&!claimed.has(day)&&(!resetDay||day>resetDay):Number.isFinite(timestamp)&&timestamp>start&&timestamp<=now&&!(day<walletLocalDay(now)&&claimed.has(day));
    if(!direction||!amount||amount<=0||e.accountId!==a.id||e.currency!==a.id||!dateValid||!title||!detail||!category||!partyKey||
      !["merchant","employer","bank","institution"].includes(type)||(direction==="income"&&type==="merchant")||
      forbidden.test(seenText)||forbidden.test(walletRecallText(seenText))||social.test(party)||names.some(n=>n===partyKey||(n.length>=2&&/\p{Script=Han}/u.test(n)&&(partyKey.includes(n)||titles.includes(n))))||
      (w.fixedRules||[]).some(rule=>rule.enabled&&walletRecallText(rule.title)&&walletRecallText(seenText).includes(walletRecallText(rule.title)))){skipped++;continue;}
    rows.push({id:`custom_${period?"history":"living"}_${now}_${rows.length}_${Math.random().toString(36).slice(2,7)}`,amountMinor:direction==="income"?amount:-amount,title,category,detail,receipt,note:`${title} · ${detail}`.slice(0,180),createdAt:new Date(timestamp).toISOString(),source:"generated",...(period?{historicalDay:day}:{})});
  }
  for(const row of rows.sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt))){
    const day=row.historicalDay||walletLocalDay(row.createdAt),event=customWalletEvent(row);
    const duplicate=entries.some(old=>(old.historicalDay||walletLocalDay(old.createdAt))===day&&Math.sign(old.amountMinor)===Math.sign(row.amountMinor)&&!old.id.startsWith("custom_opening_")&&
      (sameWalletEvent(event,customWalletEvent(old))||old.amountMinor===row.amountMinor&&similarWalletText(walletRecallText(event.title),walletRecallText(customWalletEvent(old).title))))||
      (w.customAccounts||[]).some(c=>c.id!==a.id&&c.entries.some(old=>(old.historicalDay||walletLocalDay(old.createdAt))===day&&Math.sign(old.amountMinor)===Math.sign(row.amountMinor)&&!old.id.startsWith("custom_opening_")&&sameWalletEvent(event,customWalletEvent(old))))||
      w.transactions.some(old=>(old.historicalDay||walletLocalDay(old.createdAt))===day&&fiatWalletDirection(old)===(row.amountMinor<0?"expense":"income")&&sameWalletEvent(event,old));
    const next=balance+row.amountMinor;
    if(duplicate||next<0||!Number.isSafeInteger(next)){skipped++;continue;}
    balance=next;entries.unshift(row);count++;
  }
  return {state:{...w,customAccounts:w.customAccounts!.map(c=>c.id===a.id?{...c,balanceMinor:balance,entries,generationInitialized:true}:c)},count,skipped:skipped+Math.max(0,d.entries.length-(period?80:10))};
}
async function requestCustomAssets(t:WalletTarget,prompt:string,logAppId?:"checkphone_assets") {
  const {api,preset}=apiFor(t),p=person(t);
  return sendLLMRequest(api,preset,[{role:"system",content:prompt},{role:"user",content:"按指定币种返回资产 JSON 对象。"}],[],{characterName:p.character?.name,userName:p.identity?.name},{skipOutputRegex:true,appId:"wallet_living",logAppId});
}
function assertUnchanged(t:WalletTarget,snapshot:string,persona:string){if(JSON.stringify(read(t))!==snapshot||person(t).text!==persona)throw Error('生成期间账户、设定或交易已变化，未覆盖已有钱包，请重试。');}
export async function refreshWalletLiving(ownerId?:string, logAppId?: "checkphone_assets"):Promise<{count:number;skipped:number}>{
 const t=captureWalletTarget(ownerId),key=targetKey(t);if(running.has(key))throw Error('该账户正在生成，请稍后重试。');running.add(key);
 try{
  assertWalletPreferredCurrencyReadable(t.ownerId,t.userIdentityId);
  withdrawYtbIncome(t.ownerId,t.userIdentityId);
  const current=read(t),configured=preferredWalletCurrency(t,current);
  if(configured) {
    const revision=captureWalletRevision(t.ownerId,t.userIdentityId),snapshot=JSON.stringify(current),persona=person(t).text,now=Date.now();
    const {start,isCooldown,fresh}=customAssetWindow(current,configured,now);
    const draft=settleIndependentFiat(current,now);
    if(isCooldown){
      if(JSON.stringify(draft)!==snapshot)await saveGeneratedCustomWalletState(draft,t.ownerId,t.userIdentityId,revision);
      return {count:0,skipped:0};
    }
    const names=historicalCounterpartyNames();
    const raw=await requestCustomAssets(t,customAssetPrompt(t,draft,configured,now,start,fresh),logAppId);
    assertUnchanged(t,snapshot,persona);
    const applied=applyCustomAssets(raw,t,draft,configured,now,start,fresh,undefined,names);
    if(applied.count||fresh||JSON.stringify(draft)!==snapshot)await saveGeneratedCustomWalletState(applied.state,t.ownerId,t.userIdentityId,revision);
    return {count:applied.count,skipped:applied.skipped};
  }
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
  assertWalletPreferredCurrencyReadable(ownerId);
  const original = read(target);
  const snapshot = JSON.stringify(original);
  const persona = person(target).text;
  const now = Date.now();
  const configured=preferredWalletCurrency(target,original);
  if(configured){
    const revision=captureWalletRevision(ownerId),{start,fresh,isCooldown}=customAssetWindow(original,configured,now),names=historicalCounterpartyNames();
    const draft=settleIndependentFiat(original,now);
    return {prompt:customAssetPrompt(target,draft,configured,now,start,fresh)+(isCooldown?"\n最近有成功流水，返回 entries:[]。":""),async apply(section:string){
      if(running.has(targetKey(target)))throw Error("该账户正在生成，请稍后重试。");
      assertUnchanged(target,snapshot,persona);
      if(isCooldown){
        if(JSON.stringify(draft)!==snapshot)await saveGeneratedCustomWalletState(draft,ownerId,undefined,revision);
        return;
      }
      const applied=applyCustomAssets(section,target,draft,configured,now,start,fresh,undefined,names);
      if(applied.count||fresh||JSON.stringify(draft)!==snapshot)await saveGeneratedCustomWalletState(applied.state,ownerId,undefined,revision);
      return applied.skipped?`资产：${applied.skipped} 条流水的币种或金额不符合要求`:undefined;
    }};
  }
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


// Historical generation settles a virtual role's own living expenses once,
// using the same ledger arithmetic as normal generation. No native transfer,
// opening balance, new card, fixed rule, or ordinary refresh is triggered.
type WalletHistoricalPeriod={start:string;end:string};
function walletLocalDay(value: string | number | Date): string {
  if (typeof value === "string" && validWalletHistoricalDay(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return [String(date.getFullYear()).padStart(4,"0"),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
}
function validWalletHistoricalDay(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
const walletRecallText=(value:string)=>value.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}\p{Cf}]/gu,"");
function likelySameWalletBill(tx:WalletTransaction,entry:Entry,settledCurrency:WalletCurrency,settledAmount:number):boolean {
  const day=entry.historicalDay||walletLocalDay(entry.createdAt);
  if (!day || !tx.amount || (tx.historicalDay||walletLocalDay(tx.createdAt))!==day) return false;
  const txDirection=tx.credit ? tx.amount>0 ? "expense" : "income" : tx.amount<0 ? "expense" : "income";
  if (txDirection!==entry.direction) return false;
  const moneyMatch=(tx.currency||"CNY")===settledCurrency && Math.abs(tx.amount)===settledAmount ||
    tx.originalCurrency===entry.currency && tx.originalAmount===roundWalletMoney(entry.amount,entry.currency) ||
    (tx.currency||"CNY")===entry.currency && Math.abs(tx.amount)===roundWalletMoney(entry.amount,entry.currency);
  const title=walletRecallText(entry.title),oldTitle=walletRecallText(tx.title);
  // Deliberately conservative: same-day amount or very similar description
  // may be the same existing bill under a paraphrase or a different card.
  const titleMatch=title===oldTitle || (title.length>=4 && oldTitle.length>=4 &&
    (title.includes(oldTitle)||oldTitle.includes(title)));
  return moneyMatch || (!!title && titleMatch);
}
function historicalCounterpartyNames():string[] {
  return [...new Set([
    ...loadCharacters().map(c=>c.name),...loadUserIdentities().map(u=>u.name),
    ...(loadChatContacts?.()||[]).map(c=>c.nickname||""),
    ...loadChatSessions().flatMap(s=>[s.characterRemarkForUser||"",s.alias||""]),
  ].filter((value):value is string=>typeof value==="string").map(walletRecallText).filter(Boolean))];
}
function parseHistoricalWalletEntries(raw:string,period:WalletHistoricalPeriod,w:WalletState,ownerId:string,originalNames:readonly string[]) {
  const body=raw.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,"").replace(/\s*\x60\x60\x60$/,"");
  let data:unknown;
  try { data=JSON.parse(body); } catch { throw Error("回忆账单格式有误，原账本已保留。"); }
  if(!data || typeof data!=="object" || Array.isArray(data) || Object.keys(data).some(k=>k!=="entries"))
    throw Error("回忆资产只能追加独立流水，不允许改账户或余额。");
  const rows=(data as {entries?:unknown}).entries;
  if(!Array.isArray(rows))throw Error("回忆流水格式有误，原账本已保留。");
  const names=[...new Set([...originalNames,...historicalCounterpartyNames()])];
  const claimedDays=new Set(recalledWalletDays(w));
  const allowedKeys=new Set(["direction","accountId","currency","amount","title","detail","category","day","counterparty","counterpartyType","receipt"]);
  // Positive counterparty classification is mandatory; also independently reject
  // common social transfer, debt, refund, platform and order-settlement language.
  const forbidden=/转账|转帐|红包|汇款|打款|打赏|转入|转出|划转|互转|代付|垫付|借款|还款|贷款|月供|催款|借钱|还钱|提现|充值|退款|返还|分摊|报销|收红包|人情|礼金|零花钱|压岁钱|赠与|(?:^|[^a-z])(?:transfer|wire|remittance|p2p|gift|loan|repayment|refund|reimburse|top.up|withdrawal|cashback|red.packet|venmo|paypal|zelle)(?:[^a-z]|$)|(?:youtube|ytb|直播收益|平台收益|订单结算|购物订单|取现|兑换|固定收入|固定支出)/i;
  const accepted:Entry[]=[];
  let skipped=0;
  for(const value of rows){
    if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>!allowedKeys.has(k))){skipped++;continue;}
    const r=value as Record<string,unknown>;
    const direction=r.direction==="income"||r.direction==="expense"?r.direction:null;
    const day=validWalletHistoricalDay(r.day)?r.day:"";
    const currency=r.currency as WalletCurrency;
    const amount=parseGeneratedAmount(r.amount);
    const accountId=typeof r.accountId==="string"?r.accountId.trim():"";
    const credit=accountId==="wallet_credit_card";
    const card=w.cards.find(c=>c.id===accountId);
    const title=typeof r.title==="string"?r.title.trim():"";
    const detail=typeof r.detail==="string"?r.detail.trim():"";
    const category=typeof r.category==="string"?r.category.trim():"";
    const counterparty=typeof r.counterparty==="string"?r.counterparty.trim():"";
    const counterpartyType=r.counterpartyType;
    const receipt=parseHistoricalSlip(r.receipt);
    if (r.receipt != null && !receipt) {skipped++;continue;}
    // Validate the supplemental text too. It must not bypass recall restrictions.
    const receiptText=receipt ? Object.entries(receipt).filter(([key])=>key!=="type")
      .map(([key,value])=>key==="items" ? receipt.items?.map(item=>item.name).join(" ") : String(value)).join(" ") : "";
    const text=[title,detail,category,counterparty,receiptText].join(" ");
    const normalizedParty=walletRecallText(counterparty);
    const namedPayment=walletRecallText([title,category,receiptText].join(" "));
    const socialParty=/^(?:我|你|您|本人|自己|用户|个人|角色)$|亲友|家人|父母|兄弟|姐妹|朋友|同事|同学|同伴|恋人|伴侣|熟人|亲戚|(?:^|[^a-z])(?:friend|family|relative|colleague|partner|person|user)(?:[^a-z]|$)/i;
    const involvesKnownName=names.some(name=>name===normalizedParty ||
      (name.length>=2 && /\p{Script=Han}/u.test(name) && (normalizedParty.includes(name)||namedPayment.includes(name))));
    const [y,m,d]=day.split("-").map(Number);
    const date=new Date(0);date.setFullYear(y,m-1,d);date.setHours(0,0,0,0);
    const reset=w.resetAt?walletLocalDay(w.resetAt):"";
    const ownName=loadCharacters().find(c=>c.id===ownerId)?.name;
    if(!direction || !day || day<period.start || day>period.end || claimedDays.has(day) || (!!reset&&day<=reset) ||
      !WALLET_CURRENCIES.includes(currency) || amount===null||amount<=0 ||
      (!credit&&!card)||(credit&&(!w.creditEnabled||direction!=="expense")) ||
      (!credit&&card?.id!==w.defaultCardId&&card?.currency!==currency) ||
      !title||!detail||!category||!normalizedParty||!["merchant","employer","bank","institution"].includes(String(counterpartyType)) ||
      (direction==="income"&&counterpartyType==="merchant") ||
      forbidden.test(text)||forbidden.test(walletRecallText(text))||socialParty.test(counterparty)||socialParty.test(normalizedParty)||involvesKnownName ||
      (ownName&&walletRecallText(ownName)===normalizedParty)) {skipped++;continue;}
    const entry:Entry={direction,currency,amount,receipt,title:title.slice(0,100),detail:detail.slice(0,350),category:category.slice(0,50),
      createdAt:date.toISOString(),accountId,credit,historicalDay:day};
    if(matchesFixedEntry(entry,w)){skipped++;continue;}
    accepted.push(entry);
  }
  return {entries:accepted.sort((a,b)=>a.historicalDay!.localeCompare(b.historicalDay!)),skipped};
}

/** One section of an already-authorized shared historical completion.
 * Prepare is a strictly hydrated read; apply awaits one durable
 * compare-and-commit write. No API, fixed schedule or refresh.
 */
export function prepareCheckPhoneWalletHistoricalBatch(ownerId:string,period:WalletHistoricalPeriod){
  const target=captureWalletTarget(ownerId);
  if(running.has(targetKey(target)))throw Error("该账户正在生成，请稍后重试。");
  if(!validWalletHistoricalDay(period.start)||!validWalletHistoricalDay(period.end)||
    period.start>period.end||period.end>=walletLocalDay(Date.now()))throw Error("回忆资产日期无效，只能选择今天以前。");
  assertWalletPreferredCurrencyReadable(ownerId);
  const {state:original,revision}=loadHistoricalWalletRevision(ownerId),persona=person(target).text;
  const originalNames=historicalCounterpartyNames();
  const configured=preferredWalletCurrency(target,original);
  if(configured){
    if(!configured.entries.length&&!configured.generationInitialized)throw Error("请先初始化当前自定义货币账户，再回忆旧账单。");
    const reset=original.resetAt?walletLocalDay(original.resetAt):"";
    if(reset&&period.start<=reset)throw Error("不能回忆钱包重置当日或之前的资产；请选择新账本日期。");
    const recalled=new Set(recalledWalletDays(original).filter(day=>day>=period.start&&day<=period.end));
    if(recalled.size>=(Date.parse(period.end)-Date.parse(period.start))/86400000+1)throw Error("该日期范围已回忆资产，避免重复结算，不再追加。");
    const now=Date.now();
    return {prompt:customAssetPrompt(target,original,configured,now,0,false,period),async apply(section:string){
      const key=targetKey(target);if(running.has(key))throw Error("该账户正在生成，请稍后重试。");running.add(key);
      try{
        const live=loadHistoricalWalletRevision(ownerId);
        if(live.revision!==revision||person(target).text!==persona)throw Error("生成期间账户、设定或交易已变化，未覆盖已有钱包，请重试。");
        const applied=applyCustomAssets(section,target,live.state,configured,now,0,false,period,originalNames);
        if(applied.count)await saveHistoricalWalletState(applied.state,ownerId,revision);
        return {count:applied.count,skipped:applied.skipped};
      }finally{running.delete(key);}
    }};
  }
  if(!original.roleAssetsInitialized&&!walletHasMeaningfulHistory(original))throw Error("请先初始化角色资产，再回忆旧账单。");
  const reset=original.resetAt?walletLocalDay(original.resetAt):"";
  if(reset&&period.start<=reset)throw Error("不能回忆钱包重置当日或之前的资产；请选择新账本日期。");
  const existing=original.transactions.filter(tx=>{
    const day=tx.historicalDay||walletLocalDay(tx.createdAt);
    return day>=period.start&&day<=period.end;
  });
  const previousRecall=original.transactions
    .filter(tx=>tx.historicalDay&&validWalletHistoricalDay(tx.historicalDay)&&tx.historicalDay<period.start)
    .sort((a,b)=>b.historicalDay!.localeCompare(a.historicalDay!)).slice(0,12)
    .map(tx=>({day:tx.historicalDay,title:tx.title,category:tx.category,detail:tx.detail?.slice(0,120)}));
  const claimedDays=recalledWalletDays(original).filter(day=>day>=period.start&&day<=period.end).sort();
  const days=(Date.parse(period.end)-Date.parse(period.start))/86400000+1;
  if(claimedDays.length>=days)throw Error("该日期范围已回忆资产，避免重复结算，不再追加。");
  const accounts=original.cards.map(card=>({id:card.id,title:card.title,kind:card.accountKind||"cash",currency:card.currency||original.primaryCurrency,
    balances:card.id===original.defaultCardId?Object.fromEntries(WALLET_CURRENCIES.map(c=>[c,getWalletAccountBalance(original,card.id,c)])):{[card.currency||original.primaryCurrency]:getWalletAccountBalance(original,card.id,card.currency||original.primaryCurrency)}}));
  const prompt=[
    "只回忆这部虚构手机角色本人的独立消费与外部收入。已有余额会按本次新流水实际结算，所以不得复刻已有账单、补生成真实转账、红包、人情、代付、借贷、还款、固定收支、平台或购物订单账务。",
    "不允许用户与角色、角色与其他人之间的资金往来，也不允许同一角色账户间划转、货币兑换、开卡或改余额。个人商家消费和真实外部机构收入可正常结算，不动任何其他账户。",
    "只使用现有账户ID与当前人设；不得凭空初始化资产、增设账户或改变账本属性。收入必须有时间段内可靠的生活或职业依据。",
    `日期范围（当地日期，含起止日）：${period.start} 至 ${period.end}。只能填写 day=YYYY-MM-DD，不知道日期就不生成，不编具体时分。`,
    `现有账户及当前可用余额：${JSON.stringify(accounts)}。支出不能超过可用余额。`,
    original.creditEnabled?"已开通信用卡，信用消费仅可 expense，accountId=wallet_credit_card，不生成还款。":"未开通信用卡，不生成信用消费。",
    `这些日期已成功回忆过，不再结算：${claimedDays.join("、")||"无"}。`,
    previousRecall.length ? "此前已补记并结算的旧账单，仅作生活连续性参考，不能再为同一消费结算。可记录确实在本次日期范围内新发生的独立收支："+JSON.stringify(previousRecall) : "",

    `这些是同期间已有账单，不可重复：${JSON.stringify([...existing.slice(0,80).map(tx=>({day:tx.historicalDay||walletLocalDay(tx.createdAt),title:tx.title,currency:tx.currency,amount:tx.amount,credit:tx.credit,category:tx.category})),...(original.customAccounts||[]).flatMap(c=>c.entries.filter(e=>{const day=e.historicalDay||walletLocalDay(e.createdAt);return day>=period.start&&day<=period.end;}).slice(0,80).map(e=>({day:e.historicalDay||walletLocalDay(e.createdAt),...customWalletEvent(e)})))])}。`,
    `固定规则由程序独立维护（不在本次结算）：${JSON.stringify((original.fixedRules||[]).filter(r=>r.enabled).map(r=>({title:r.title,kind:r.kind,currency:r.currency,amount:r.amount})))}。`,
    `当前人设：${persona}；经济情况：${original.wealthLevel||"按人设"}；收入来源：${original.incomeSources||"无明确收入来源时不虚构"}。`,
    walletWorldBook(target,original,historicalWalletContext(target,period)),
    historicalSlipPrompt,
    "只输出一个JSON对象 {\"entries\":[{\"direction\":\"expense或income\",\"accountId\":\"现有账户ID\",\"currency\":\"ISO币种\",\"amount\":正数,\"title\":\"简短中文标题\",\"detail\":\"记录说明\",\"receipt\":{\"type\":\"对应英文键\"},\"category\":\"分类\",\"day\":\"YYYY-MM-DD\",\"counterparty\":\"商家或外部机构类型的名称（不写任何个人名）\",\"counterpartyType\":\"merchant/employer/bank/institution\"}]}。收入方类型限 employer/bank/institution，消费方限商家或机构，不把用户、其他角色、个人姓名或朋友称谓写成交易对方。若是与朋友用餐且直接向商家付款，可正常写独立消费。没有合规内容返回 entries: []。"
  ].join("\n");
  return {prompt,async apply(section:string):Promise<{count:number;skipped:number}>{
    const key=targetKey(target);
    if(running.has(key))throw Error("该账户正在生成，请稍后重试。");
    running.add(key);
    try {
      const live=loadHistoricalWalletRevision(ownerId);
      if(live.revision!==revision||person(target).text!==persona)throw Error("生成期间账户、设定或交易已变化，未覆盖已有钱包，请重试。");
      const result=parseHistoricalWalletEntries(section,period,live.state,ownerId,originalNames);
      const applied=applyLiving(live.state,result.entries,Date.now());
      if(applied.count)await saveHistoricalWalletState(applied.state,ownerId,revision);
      return {count:applied.count,skipped:applied.skipped+result.skipped};
    } finally { running.delete(key); }
  }};
}

export async function resetWalletAccount(t:WalletTarget):Promise<WalletState>{
 const key=targetKey(t);if(running.has(key))throw Error('该账户正在生成，请稍后重试。');running.add(key);
 try{
  assertWalletPreferredCurrencyReadable(t.ownerId,t.userIdentityId);
  const old=read(t),snapshot=JSON.stringify(old),persona=person(t).text,now=Date.now(),epoch=`wallet_${now}_${Math.random().toString(36).slice(2,9)}`;
  const blocked=new Set(old.blockedMessageIds||[]);
  for(const session of loadChatSessions().filter(s=>t.ownerId?(s.contactId===t.ownerId||!!s.isGroup&&!!s.participantIds?.includes(t.ownerId)):resolveUserIdentity(s.isGroup?undefined:s.contactId,s.isGroup?'group_chat':'chat')?.id===t.userIdentityId))for(const m of loadChatMessages(session.id))if(Date.parse(m.createdAt)<=now)blocked.add(m.id);
  let draft:WalletState={...old,customAccounts:old.customAccounts?.map(a=>({...a,entries:[],balanceMinor:0,generationInitialized:false})),financeEpoch:epoch,resetAt:new Date(now).toISOString(),balance:0,currencyBalances:{},cards:old.cards.map(c=>({...c,balance:0})),transactions:[],creditDebts:{},fixedSettlements:{},fixedDebtBalances:Object.fromEntries((old.fixedRules||[]).filter(r=>r.kind==='debt'&&r.debtTarget==='loan').map(r=>[r.id,r.principal||0])),lastLivingRefreshAt:undefined,roleAssetsInitialized:false,processedReferences:walletResetReceipts(old),blockedMessageIds:[...blocked]};
  const configured=preferredWalletCurrency(t,draft);
  if(configured){
    const revision=captureWalletRevision(t.ownerId,t.userIdentityId),start=now-7*86400000,names=historicalCounterpartyNames();
    const raw=await requestCustomAssets(t,customAssetPrompt(t,draft,configured,now,start,true));
    assertUnchanged(t,snapshot,persona);
    const applied=applyCustomAssets(raw,t,draft,configured,now,start,true,undefined,names);
    return saveGeneratedCustomWalletState(settleIndependentFiat(applied.state,now),t.ownerId,t.userIdentityId,revision);
  }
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
