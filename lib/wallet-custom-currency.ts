import {parseSlip,parseHistoricalSlip,type Slip} from "./wallet-slip";
// A fictional currency is an owner-scoped ledger, not an ISO currency or payment rail.
// All entries are signed integers in the currency's smallest unit.
export type WalletCustomDraft = {
  name: string; unit: string; side: "before" | "after"; digits: 0 | 1 | 2;
  rate: number | null; cardFinish?: "black" | "green" | "red" | "white";
};
export type WalletCustomChatRef = {
  messageId: string; action: "send" | "claim" | "refund"; debitId?: string; claimant?: string; money?: WalletCustomMoney;
  mediaType?: "transfer" | "red_packet"; payerName?:string; recipientName?:string; note?:string;
  groupAwards?: WalletCustomGroupAward[];
  groupReturned?: {amountMinor:number;entryId:string};
};
export type WalletCustomGroupAward = {party:string;amountMinor:number;entryId:string;name:string};
export type WalletCustomEntry = {id: string; amountMinor: number; createdAt: string; note: string; source?:"generated"; historicalDay?:string; title?:string; category?:string; detail?:string; receipt?:Slip; chat?: WalletCustomChatRef};
export type WalletCustomAccount = WalletCustomDraft & {id: string; balanceMinor: number; entries: WalletCustomEntry[]; generationInitialized?:boolean};
export type WalletCustomMoney = Pick<WalletCustomDraft,"name"|"unit"|"side"|"digits"> & {
  accountId: string; amountMinor: number; payer: string; recipient?: string;
  groupId?:string; groupRecipients?:string[]; groupCount?:number;
};
export const isWalletCustomAccountId = (value: unknown): value is string => typeof value === "string" && /^custom_[a-zA-Z0-9_-]{1,100}$/.test(value);
const reference = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 256 && !/[\x00-\x1f\x7f]/.test(value);
const ownerReference = (value: unknown): value is string => reference(value) && /^(role|user):.+$/.test(value);
export function normalizeWalletCustomMoney(value: unknown): WalletCustomMoney | null {
  const v = value as Partial<WalletCustomMoney> | null;
  const draft = normalizeWalletCustomDraft(value);
  if (!v || !draft || !isWalletCustomAccountId(v.accountId) || !Number.isSafeInteger(v.amountMinor) || v.amountMinor! <= 0 || !ownerReference(v.payer) || (v.recipient !== undefined && !ownerReference(v.recipient))) return null;
  if (v.groupId !== undefined && !reference(v.groupId)) return null;
  const packet = v.groupRecipients !== undefined || v.groupCount !== undefined;
  if (packet && (!v.groupId || v.recipient || !Array.isArray(v.groupRecipients) || !v.groupRecipients.length || v.groupRecipients.length>200 || !v.groupRecipients.every(ownerReference) || new Set(v.groupRecipients).size!==v.groupRecipients.length ||
      !Number.isSafeInteger(v.groupCount) || v.groupCount!<1 || v.groupCount!>10000 || v.groupCount!>v.amountMinor!)) return null;
  if (!packet && !v.recipient) return null;
  const {name,unit,side,digits} = draft;
  return {name,unit,side,digits,accountId:v.accountId,amountMinor:v.amountMinor!,payer:v.payer,recipient:v.recipient,
    ...(v.groupId?{groupId:v.groupId}:{}),...(packet?{groupRecipients:[...v.groupRecipients!],groupCount:v.groupCount}: {})};
}
function normalizeChatReference(value: unknown): WalletCustomChatRef | undefined {
  const v = value as Partial<WalletCustomChatRef> | null;
  if (!v || !reference(v.messageId) || (v.action !== "send" && v.action !== "claim" && v.action !== "refund")) return undefined;
  const money = normalizeWalletCustomMoney(v.money);
  if (v.action === "send" && !money) return undefined;
  if (v.action !== "send" && (!reference(v.debitId) || !ownerReference(v.claimant))) return undefined;
  const name=(label:unknown)=>typeof label==="string"?label.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g," ").trim().slice(0,60):undefined;
  let groupAwards:WalletCustomGroupAward[]|undefined;
  if(v.groupAwards!==undefined){
    if(v.action!=="send"||!money||!Array.isArray(v.groupAwards)||v.groupAwards.length>(money.groupCount||1)||
        !v.groupAwards.every(a=>a&&ownerReference(a.party)&&reference(a.entryId)&&Number.isSafeInteger(a.amountMinor)&&a.amountMinor>0&&typeof a.name==="string"&&
          (money.groupRecipients ? money.groupRecipients.includes(a.party) : money.recipient===a.party)))return undefined;
    if(new Set(v.groupAwards.map(a=>a.party)).size!==v.groupAwards.length || new Set(v.groupAwards.map(a=>a.entryId)).size!==v.groupAwards.length)return undefined;
    groupAwards=v.groupAwards.map(a=>({...a,name:name(a.name)||"群成员"}));
  }
  const groupReturned=v.groupReturned;
  const awarded=(groupAwards||[]).reduce((sum,a)=>sum+a.amountMinor,0);
  if(money&&(!Number.isSafeInteger(awarded)||awarded>money.amountMinor||
    (groupAwards?.length===(money.groupCount||1)&&awarded!==money.amountMinor)))return undefined;
  if(groupReturned!==undefined&&(v.action!=="send"||!money||!groupReturned||!reference(groupReturned.entryId)||
    !Number.isSafeInteger(groupReturned.amountMinor)||groupReturned.amountMinor<=0||groupReturned.amountMinor!==money.amountMinor-awarded))return undefined;
  return {messageId:v.messageId,action:v.action,...(money ? {money} : {}),...(v.action !== "send" ? {debitId:v.debitId,claimant:v.claimant} : {}),
    ...(v.mediaType==="transfer"||v.mediaType==="red_packet" ? {mediaType:v.mediaType} : {}),
    ...(v.payerName ? {payerName:name(v.payerName)} : {}),...(v.recipientName ? {recipientName:name(v.recipientName)} : {}),
    ...(typeof v.note==="string" && v.note.trim() ? {note:v.note.trim().slice(0,180)} : {}),
    ...(groupAwards ? {groupAwards} : {}),...(groupReturned ? {groupReturned:{...groupReturned}} : {})};
}
export function customNameKey(value: string) { return value.trim().normalize("NFKC").toLowerCase(); }
const fiatNames = new Set(["人民币","美元","美金","日元","日圆","韩元","欧元","港元","港币","台币","新台币","澳元","cny","usd","jpy","krw","eur","hkd","twd","aud"]);
export function isReservedWalletCurrencyName(name:string) { return fiatNames.has(customNameKey(name)); }
function isCardFinish(value: unknown): value is NonNullable<WalletCustomDraft["cardFinish"]> {
  return value === "black" || value === "green" || value === "red" || value === "white";
}

export function normalizeWalletCustomDraft(value: unknown): WalletCustomDraft | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const label = (s: unknown, max: number) => typeof s === "string" && s.trim().length <= max && !/[\x00-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/.test(s) ? s.trim() : "";
  const name = label(v.name, 24), unit = label(v.unit, 12);
  if (!name || !unit || (v.side!=="before" && v.side!=="after") || ![0, 1, 2].includes(v.digits as number)) return null;
  const rate = v.rate ?? null;
  if (rate !== null && (typeof rate !== "number" || !Number.isFinite(rate) || rate < 1e-8 || rate > 1e8)) return null;
  const cardFinish = v.cardFinish ?? "black";
  if (!isCardFinish(cardFinish)) return null;
  return {name, unit, side: v.side as WalletCustomDraft["side"], digits: v.digits as WalletCustomDraft["digits"], rate: rate as number|null, cardFinish};
}
export function normalizeWalletCustomAccounts(input: unknown): WalletCustomAccount[] {
  if (!Array.isArray(input)) return [];
  const ids = new Set<string>();
  return input.flatMap((raw: unknown) => {
    if (!raw || typeof raw !== "object") return [];
    const row = raw as Partial<WalletCustomAccount>;
    // A newer card design must not hide an otherwise valid saved ledger.
    const draft = normalizeWalletCustomDraft(isCardFinish(row.cardFinish) ? row : { ...row, cardFinish: "black" });
    if (!draft || !isWalletCustomAccountId(row.id) || ids.has(row.id) || !Array.isArray(row.entries)) return [];
    const entries:WalletCustomEntry[] = [], seen = new Set<string>(); let balanceMinor = 0;
    for (const entry of row.entries) {
      if (!entry || typeof entry.id !== "string" || seen.has(entry.id) || !Number.isSafeInteger(entry.amountMinor) || !entry.amountMinor || !Number.isFinite(Date.parse(entry.createdAt))) return [];
      balanceMinor += entry.amountMinor;
      if (!Number.isSafeInteger(balanceMinor)) return [];
      const chat = normalizeChatReference(entry.chat);
      const receipt=entry.historicalDay?parseHistoricalSlip(entry.receipt):parseSlip(entry.receipt);
      const generated=entry.source==="generated" && !chat ? {
        ...(typeof entry.detail==="string"&&entry.detail.trim()?{detail:entry.detail.trim().slice(0,350)}:{}),
        ...(receipt?{receipt}:{}),
        source:"generated" as const,
        ...(typeof entry.title==="string" && entry.title.trim()?{title:entry.title.trim().slice(0,120)}:{}),
        ...(typeof entry.category==="string" && entry.category.trim()?{category:entry.category.trim().slice(0,80)}:{}),
        ...(typeof entry.historicalDay==="string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.historicalDay)?{historicalDay:entry.historicalDay}:{})
      }:{};
      entries.push({id:entry.id, amountMinor:entry.amountMinor, createdAt:entry.createdAt, note: typeof entry.note === "string" ? entry.note.slice(0,180) : "", ...generated, ...(chat ? {chat} : {})});
      seen.add(entry.id);
    }
    if(balanceMinor<0)return [];
    ids.add(row.id);
    return [{...draft,id:row.id,balanceMinor,entries,...(row.generationInitialized===true?{generationInitialized:true}:{})}];
  });
}
export function formatWalletCustomAmount(c: Pick<WalletCustomDraft,"unit"|"side"|"digits">, minor: number) {
  if(!Number.isSafeInteger(minor))return "—";
  const integer=String(Math.abs(minor)).padStart(c.digits+1,"0");
  const whole=(c.digits?integer.slice(0,-c.digits):integer).replace(/\B(?=(\d{3})+(?!\d))/g,",");
  const value=whole+(c.digits?"."+integer.slice(-c.digits):"");
  return (minor < 0 ? "−" : "") + (c.side === "before" ? c.unit + value : value + " " + c.unit);
}
export function parseWalletCustomMinor(value:string, digits:0|1|2):number|null {
  const match = /^([+-]?)(\d{1,9})(?:\.(\d{1,2}))?$/.exec(value.trim().normalize("NFKC"));
  if(!match || (match[3]?.length || 0)>digits)return null;
  const minor=Number(match[2]+(match[3]||"").padEnd(digits,"0"))*(match[1]==="-"?-1:1);
  return minor || null;
}

export type ChatWalletParty = { ownerId?: string; userIdentityId?: string };
export function chatWalletPartyKey(party: ChatWalletParty): string {
    return party.ownerId ? `role:${party.ownerId}` : `user:${party.userIdentityId || "default"}`;
}

export function chatWalletPartyFromKey(value: string): ChatWalletParty | null {
    if (value.startsWith("role:") && value.length > 5) return { ownerId: value.slice(5) };
    if (value.startsWith("user:") && value.length > 5) return { userIdentityId: value.slice(5) === "default" ? undefined : value.slice(5) };
    return null;
}

export function customMoneyFromAccount(
    account: WalletCustomAccount, amount: number, payer: ChatWalletParty, recipient?: string,
    group?:Pick<WalletCustomMoney,"groupId"|"groupRecipients"|"groupCount">,
): WalletCustomMoney | null {
    const { name, unit, side, digits, id: accountId } = account;
    const amountMinor = parseWalletCustomMinor(String(amount), digits);
    if (!amountMinor || amountMinor < 0 || chatWalletPartyKey(payer) === recipient) return null;
    return normalizeWalletCustomMoney({ name, unit, side, digits, accountId, amountMinor, payer: chatWalletPartyKey(payer), recipient, ...group });
}

export function sameChatCustomDenomination(a: Pick<WalletCustomMoney, "name" | "unit" | "digits">, b: Pick<WalletCustomMoney, "name" | "unit" | "digits">): boolean {
    return customNameKey(a.name) === customNameKey(b.name) && a.unit.normalize("NFKC") === b.unit.normalize("NFKC") && a.digits === b.digits;
}

export function sameChatCustomMoney(a: WalletCustomMoney, b: WalletCustomMoney): boolean {
    return a.accountId === b.accountId && a.payer === b.payer && a.recipient === b.recipient && a.amountMinor === b.amountMinor && a.side === b.side &&
      a.groupId===b.groupId && a.groupCount===b.groupCount && (a.groupRecipients?.length??0)===(b.groupRecipients?.length??0) &&
      (a.groupRecipients??[]).every((party,i)=>party===b.groupRecipients?.[i]) && sameChatCustomDenomination(a, b);
}

