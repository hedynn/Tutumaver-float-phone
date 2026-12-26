import { chatWalletPartyFromKey, chatWalletPartyKey, customMoneyFromAccount, sameChatCustomDenomination, sameChatCustomMoney, type ChatWalletParty, customNameKey, isReservedWalletCurrencyName, formatWalletCustomAmount, normalizeWalletCustomAccounts, normalizeWalletCustomDraft, normalizeWalletCustomMoney, parseWalletCustomMinor, type WalletCustomDraft, type WalletCustomEntry, type WalletCustomMoney, type WalletCustomGroupAward } from "./wallet-custom-currency";
import { parseSlip } from "./wallet-slip";
import { DEFAULT_WALLET_BANKS, localWalletBankName, walletBankForCurrencyChange } from "./wallet-bank-labels";
import {normalizeWalletFixedRules, walletAllocatedBalance} from "./wallet-fixed-rules";
import { kvGet, kvRemove, kvSet, registerDynamicPrefix, registerKvMigration, isKvHydrated, kvCommitIfUnchanged, readPersistedWalletRecords, ChatWalletRetryBlockedError, type WalletRetryEdit } from "./kv-db";
import { loadBindingConfig, loadUserIdentities, resolveUserIdentity } from "./settings-storage";
import type { WalletAccountType, WalletCard, WalletCurrency, WalletPaymentInput, WalletPaymentResult, WalletState, WalletTransaction } from "./wallet-types";

const WALLET_STATE_KEY = "ai_phone_wallet_state_v1";
const LEGACY_DEFAULT_WALLET_CARD_ID = "wallet_default_balance_card";
const DEFAULT_WALLET_BANK_CARD_ID = "wallet_default_bank_card";
const DEFAULT_WALLET_BALANCE = 10000;
const CHARACTER_WALLET_PREFIX = "ai_phone_character_wallet_v1_";
const USER_WALLET_PREFIX = "ai_phone_user_wallet_v1_";
const LEGACY_USER_WALLET_OWNER_KEY = "ai_phone_wallet_legacy_owner_v1";
const UNASSIGNED_LEGACY_OWNER = "legacy-unassigned";
export const WALLET_CURRENCIES: WalletCurrency[] = ["CNY", "KRW", "JPY", "USD", "EUR", "HKD", "TWD", "AUD"];
// Reference rates in CNY, deliberately fixed and shown as estimates in the UI.
export const WALLET_REFERENCE_RATES: Record<string, number> = { CNY: 1, KRW: 0.0052, JPY: 0.047, USD: 7.1, EUR: 8.25, HKD: 0.91, TWD: 0.22, AUD: 4.8 };
const CUSTOM_CURRENCIES_KEY = "ai_phone_wallet_custom_currencies_v1";
export type CustomWalletCurrency = { code: string; rate: number; symbol: string };
export function getCustomWalletCurrencies(): CustomWalletCurrency[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(kvGet(CUSTOM_CURRENCIES_KEY) || "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is CustomWalletCurrency => Boolean(item && typeof item === "object" && /^[A-Z]{3}$/.test(String((item as CustomWalletCurrency).code)) && Number.isFinite(Number((item as CustomWalletCurrency).rate)) && Number((item as CustomWalletCurrency).rate) > 0)).map(item => ({ code: item.code, rate: Number(item.rate), symbol: String(item.symbol || item.code).slice(0, 12) }));
  } catch { return []; }
}
export function syncCustomWalletCurrencies(): void {
  for (const item of getCustomWalletCurrencies()) {
    if (!WALLET_CURRENCIES.includes(item.code)) WALLET_CURRENCIES.push(item.code);
    if (!(item.code in WALLET_REFERENCE_RATES)) WALLET_REFERENCE_RATES[item.code] = item.rate;
  }
}
export function registerCustomWalletCurrency(codeInput: string, rate: number, symbolInput: string): boolean {
  const code = codeInput.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code) || !Number.isFinite(rate) || rate <= 0) return false;
  if (code in WALLET_REFERENCE_RATES && !getCustomWalletCurrencies().some(item => item.code === code)) return false;
  const currencies = getCustomWalletCurrencies().filter(item => item.code !== code);
  kvSet(CUSTOM_CURRENCIES_KEY, JSON.stringify([...currencies, { code, rate, symbol: symbolInput.trim().slice(0, 12) || code }]));
  if (!WALLET_CURRENCIES.includes(code)) WALLET_CURRENCIES.push(code);
  WALLET_REFERENCE_RATES[code] = rate;
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(WALLET_UPDATED_EVENT));
  return true;
}
export function walletCurrency(value: unknown): WalletCurrency {
  syncCustomWalletCurrencies();
  return WALLET_CURRENCIES.includes(value as WalletCurrency) ? value as WalletCurrency : "CNY";
}
export function roundWalletMoney(value: number, currency: WalletCurrency): number {
  return Math.round(value * (currency === "KRW" || currency === "JPY" ? 1 : 100)) / (currency === "KRW" || currency === "JPY" ? 1 : 100);
}
export function exchangeWalletAmount(amount: number, from: WalletCurrency, to: WalletCurrency): number {
  syncCustomWalletCurrencies();
  return roundWalletMoney(amount * WALLET_REFERENCE_RATES[from] / WALLET_REFERENCE_RATES[to], to);
}
export function formatCurrencyAmount(amount: number, currency: WalletCurrency): string {
  const symbol: Record<string, string> = { CNY: "¥", KRW: "₩", JPY: "¥", USD: "$", EUR: "€", HKD: "HK$", TWD: "NT$", AUD: "A$" };
  const customSymbol = getCustomWalletCurrencies().find(item => item.code === currency)?.symbol;
  const formatted = Math.abs(amount).toLocaleString("zh-CN", { minimumFractionDigits: currency === "KRW" || currency === "JPY" ? 0 : 2, maximumFractionDigits: currency === "KRW" || currency === "JPY" ? 0 : 2 });
  return `${amount < 0 ? "-" : ""}${customSymbol || symbol[currency] || currency + " "}${formatted}${currency === "JPY" ? " JPY" : ""}`;
}

export const WALLET_BALANCE_ACCOUNT_ID = "wallet_balance_account";
export const WALLET_UPDATED_EVENT = "wallet-state-updated";

registerKvMigration(WALLET_STATE_KEY);
registerKvMigration(LEGACY_USER_WALLET_OWNER_KEY);
registerKvMigration(CUSTOM_CURRENCIES_KEY);
registerDynamicPrefix(CHARACTER_WALLET_PREFIX);
registerDynamicPrefix(USER_WALLET_PREFIX);

export function getActiveUserWalletIdentityId(): string | null {
  return resolveUserIdentity()?.id || null;
}

function userWalletKey(identityId: string): string {
  return `${USER_WALLET_PREFIX}${encodeURIComponent(identityId)}`;
}

function isNewerIdentityThanWallet(identityId: string, legacyRaw: string): boolean {
  const match = /^identity-(\d{13})$/.exec(identityId);
  if (!match) return false;
  try {
    const lastWalletUpdate = Date.parse((JSON.parse(legacyRaw) as WalletState).updatedAt);
    return Number.isFinite(lastWalletUpdate) && Number(match[1]) > lastWalletUpdate + 1000;
  } catch { return false; }
}

function isUnchangedLegacyCopy(walletRaw: string, legacyRaw: string): boolean {
  if (walletRaw === legacyRaw) return true;
  try {
    const current = migrateLegacyParsedState(JSON.parse(walletRaw) as Record<string, unknown>);
    const legacy = migrateLegacyParsedState(JSON.parse(legacyRaw) as Record<string, unknown>);
    if(current.financeEpoch || current.customAccounts?.length)return false;
    return current.balance === legacy.balance
      && JSON.stringify(current.currencyBalances || {}) === JSON.stringify(legacy.currencyBalances || {})
      && JSON.stringify(current.creditDebts || {}) === JSON.stringify(legacy.creditDebts || {})
      && JSON.stringify(current.transactions.map(tx => tx.id).sort()) === JSON.stringify(legacy.transactions.map(tx => tx.id).sort());
  } catch { return false; }
}

function walletKey(ownerId?: string, userIdentityId?: string): string {
  if (ownerId) return `${CHARACTER_WALLET_PREFIX}${ownerId}`;
  const identityId = userIdentityId || getActiveUserWalletIdentityId();
  if (!identityId) return WALLET_STATE_KEY;
  const key = userWalletKey(identityId);
  const legacy = kvGet(WALLET_STATE_KEY);
  // The binding can still contain a deleted identity ID while the visible
  // profile falls back to a newly created identity. Preserve that owner.
  const boundOwnerId = loadBindingConfig().globalDefaults.userIdentityId || null;
  const recordedOwnerId = kvGet(LEGACY_USER_WALLET_OWNER_KEY);
  if (!recordedOwnerId) {
    const legacyOwnerId = boundOwnerId || getActiveUserWalletIdentityId() || identityId;
    if (legacy && !(legacyOwnerId === identityId && isNewerIdentityThanWallet(identityId, legacy))) {
      const ownerKey = userWalletKey(legacyOwnerId);
      if (!kvGet(ownerKey)) kvSet(ownerKey, legacy);
      kvSet(LEGACY_USER_WALLET_OWNER_KEY, legacyOwnerId);
    } else {
      kvSet(LEGACY_USER_WALLET_OWNER_KEY, UNASSIGNED_LEGACY_OWNER);
    }
  } else if (recordedOwnerId === identityId && legacy && isNewerIdentityThanWallet(identityId, legacy)) {
    const current = kvGet(key);
    // The previous version may already have copied the old wallet into a new
    // identity. Only undo a financial mirror with no additional transactions.
    if (current && isUnchangedLegacyCopy(current, legacy)) {
      if (boundOwnerId && boundOwnerId !== identityId) {
        const originalKey = userWalletKey(boundOwnerId);
        if (!kvGet(originalKey)) kvSet(originalKey, legacy);
      }
      kvRemove(key);
      kvSet(LEGACY_USER_WALLET_OWNER_KEY, boundOwnerId && boundOwnerId !== identityId ? boundOwnerId : UNASSIGNED_LEGACY_OWNER);
    }
  }
  return key;
}

/** Inspect a positively identified ledger without initialization, migration,
 * dispatch, or persistence. Used only for receipt evidence. */
export function readChatReceiptWalletTransactions(owner: { ownerId?: string; userIdentityId?: string }): readonly WalletTransaction[] | undefined {
  if (!owner.ownerId && !owner.userIdentityId) return undefined;
  try {
    const key = owner.ownerId ? `${CHARACTER_WALLET_PREFIX}${owner.ownerId}` : userWalletKey(owner.userIdentityId!);
    const raw = kvGet(key);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Pick<WalletState, "transactions">;
    return Array.isArray(parsed.transactions) && parsed.transactions.every(row =>
      row && typeof row.id === "string" && typeof row.kind === "string" && Number.isFinite(row.amount))
      ? parsed.transactions : undefined;
  } catch { return undefined; }
}

export function findUserWalletIdentityByTransaction(transactionId: string): string | null {
  if (!transactionId || typeof window === "undefined") return null;
  const ids = new Set([getActiveUserWalletIdentityId(), kvGet(LEGACY_USER_WALLET_OWNER_KEY), ...loadUserIdentities().map(identity => identity.id)]);
  for (const id of ids) {
    if (!id) continue;
    try {
      const raw = kvGet(userWalletKey(id));
      if (raw && (JSON.parse(raw) as WalletState).transactions?.some(tx => tx.id === transactionId)) return id;
    } catch { /* Ignore a damaged wallet; other identities can still be checked. */ }
  }
  return null;
}

function cleanText(value: unknown, maxLength: number): string {
  return String(value ?? "").replace(/\u0000/g, "").trim().slice(0, maxLength);
}

function normalizeMoney(value: unknown): number {
  const amount = typeof value === "number" ? value : Number(String(value ?? "").replace(/[¥￥元,\s]/g, ""));
  if (!Number.isFinite(amount)) return 0;
  return Math.max(0, Math.round(amount * 100) / 100);
}

function normalizeSignedMoney(value: unknown): number {
  const amount = typeof value === "number" ? value : Number(String(value ?? "").replace(/[¥￥元,\s]/g, ""));
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100) / 100;
}

function generateWalletId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
function validWalletDate(value?: string): string {
  return value && Number.isFinite(Date.parse(value)) && Date.parse(value) <= Date.now() ? new Date(value).toISOString() : new Date().toISOString();
}

function isBalanceAccountId(accountId: string | undefined): boolean {
  return !accountId || accountId === WALLET_BALANCE_ACCOUNT_ID || accountId === LEGACY_DEFAULT_WALLET_CARD_ID;
}

function getAccountType(accountId: string): WalletAccountType {
  return isBalanceAccountId(accountId) ? "balance" : "card";
}

function createDefaultWalletCard(now = new Date().toISOString()): WalletCard {
  return {
    id: DEFAULT_WALLET_BANK_CARD_ID,
    title: "储蓄卡",
    bankLabel: DEFAULT_WALLET_BANKS.CNY,
    maskedNumber: `**** **** **** ${String(Math.floor(Math.random() * 10000)).padStart(4, "0")}`,
    cardStyle: "graphite",
    balance: 0,
    note: "系统自动创建的默认银行卡",
    accentLabel: "储蓄",
    isDefault: true,
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeCard(value: unknown): WalletCard | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const id = cleanText(record.id, 120);
  const title = cleanText(record.title, 80);
  if (!id || !title) return null;
  const normalizedTitle = title === "备用余额卡" ? "储蓄卡" : title;
  const rawStyle = cleanText(record.cardStyle, 40);
  const cardStyle = rawStyle === "graphite" || rawStyle === "silver" ? rawStyle : "obsidian";
  const now = new Date().toISOString();
  return {
    id,
    title: normalizedTitle,
    bankLabel: cleanText(record.bankLabel, 80) || "CHAT WALLET",
    maskedNumber: cleanText(record.maskedNumber, 40) || (record.currency ? "" : "**** **** **** 0000"),
    cardStyle,
    balance: normalizeMoney(record.balance),
    currency: typeof record.currency === "string" ? walletCurrency(record.currency) : undefined,
    accountKind: record.accountKind === "cash" || record.accountKind === "savings" || record.accountKind === "investment" ? record.accountKind : undefined,
    note: cleanText(record.note, 240),
    accentLabel: cleanText(record.accentLabel, 24) || "储蓄",
    isDefault: record.isDefault === true,
    createdAt: cleanText(record.createdAt, 80) || now,
    updatedAt: cleanText(record.updatedAt, 80) || now,
  };
}

function normalizeTransaction(value: unknown): WalletTransaction | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const id = cleanText(record.id, 120);
  const rawCardId = cleanText(record.cardId, 120);
  const cardId = rawCardId === LEGACY_DEFAULT_WALLET_CARD_ID ? WALLET_BALANCE_ACCOUNT_ID : rawCardId;
  const title = cleanText(record.title, 120);
  const rawKind = cleanText(record.kind, 40);
  const kind = rawKind === "currency_exchange" || rawKind === "payment" || rawKind === "adjustment" || rawKind === "transfer_out" || rawKind === "refund"
    ? rawKind
    : "transfer_in";
  if (!id || !cardId || !title) return null;
  const rawAccountType = cleanText(record.accountType, 40);
  return {
    id,
    cardId,
    accountType: rawAccountType === "card" || rawAccountType === "balance" ? rawAccountType : getAccountType(cardId),
    title,
    amount: normalizeSignedMoney(record.amount),
    kind,
    category: cleanText(record.category, 80) || "余额",
    createdAt: cleanText(record.createdAt, 80) || new Date().toISOString(),
    ...(typeof record.historicalDay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(record.historicalDay) &&
      Number.isFinite(Date.parse(record.historicalDay)) && new Date(record.historicalDay).toISOString().slice(0, 10) === record.historicalDay
      ? { historicalDay: record.historicalDay } : {}),
    detail: cleanText(record.detail, 400),
    receipt: parseSlip(record.receipt),
    balanceAfter: normalizeMoney(record.balanceAfter),
    relatedOrderId: cleanText(record.relatedOrderId, 120) || undefined,
    currency: walletCurrency(record.currency),
    originalCurrency: record.originalCurrency ? walletCurrency(record.originalCurrency) : undefined,
    originalAmount: record.originalAmount == null ? undefined : normalizeMoney(record.originalAmount),
    exchangeRate: typeof record.exchangeRate === "number" && Number.isFinite(record.exchangeRate) ? record.exchangeRate : undefined,
    exchangeToCurrency: typeof record.exchangeToCurrency === "string" ? walletCurrency(record.exchangeToCurrency) : undefined,
    exchangeToAmount: typeof record.exchangeToAmount === "number" && Number.isFinite(record.exchangeToAmount) ? normalizeMoney(record.exchangeToAmount) : undefined,
    relatedMessageId: cleanText(record.relatedMessageId, 120) || undefined,
    source: record.source === "generated" || record.source === "manual" ? record.source : "app",
    credit: record.credit === true,
  };
}

function normalizeWalletState(state: WalletState, preserveAccounts: boolean): WalletState {
  syncCustomWalletCurrencies();
  const customAccounts=normalizeWalletCustomAccounts(state.customAccounts);
  const now = new Date().toISOString();
  const normalized = state.cards.map(normalizeCard).filter((card): card is WalletCard => Boolean(card));
  const cards = normalized.length ? normalized : [createDefaultWalletCard(now)];
  const debitCard = cards.find(card => card.id === state.defaultCardId) || cards[0];
  const defaultCardId = debitCard.id;
  const cnyTotal = normalizeMoney(state.balance) + cards.reduce((sum, card) => sum + (preserveAccounts && card.currency ? 0 : normalizeMoney(card.balance)), 0);
  const currencyBalances = Object.fromEntries(WALLET_CURRENCIES.filter(currency => currency !== "CNY").map(currency => [currency, roundWalletMoney(Math.max(0, Number(state.currencyBalances?.[currency]) || 0), currency)]));
  const remaining = { ...currencyBalances, CNY: cnyTotal } as Record<string, number>;
  const seen = new Set([defaultCardId]);
  const secondaryCards = preserveAccounts ? cards.flatMap(card => {
    if (seen.has(card.id)) return [];
    seen.add(card.id);
    const currency = card.currency ?? "CNY";
    const balance = roundWalletMoney(Math.min(normalizeMoney(card.balance), remaining[currency] || 0), currency);
    remaining[currency] = roundWalletMoney((remaining[currency] || 0) - balance, currency);
    return [{ ...card, currency, balance, isDefault: false }];
  }) : [];
  return {
    ...(customAccounts.length ? {customAccounts} : {}),
    preferredCustomAccountId:customAccounts.some(c=>c.id===state.preferredCustomAccountId)?state.preferredCustomAccountId:undefined,
    financeEpoch: typeof state.financeEpoch === "string" ? state.financeEpoch : undefined,
    resetAt: state.resetAt && Number.isFinite(Date.parse(state.resetAt)) ? state.resetAt : undefined,
    fixedRules: normalizeWalletFixedRules(state.fixedRules, WALLET_CURRENCIES),
    fixedSettlements: state.fixedSettlements || {},
    fixedDebtBalances: state.fixedDebtBalances || {},
    processedReferences: state.processedReferences || {},
    blockedMessageIds: Array.isArray(state.blockedMessageIds) ? state.blockedMessageIds.filter(id=>typeof id==='string') : [],
    balance: cnyTotal,
    cards: [{ ...debitCard, bankLabel: localWalletBankName(debitCard.bankLabel, walletCurrency(state.primaryCurrency)), isDefault: true, balance: 0, title: preserveAccounts ? debitCard.title : "储蓄卡" }, ...secondaryCards],
    transactions: state.transactions.map(normalizeTransaction).filter((tx): tx is WalletTransaction => !!tx).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    defaultCardId,
    updatedAt: state.updatedAt || now,
    currencyBalances,
    primaryCurrency: walletCurrency(state.primaryCurrency),
    displayCurrency: walletCurrency(state.displayCurrency),
    autoConvertReceived: state.autoConvertReceived === true,
    wealthLevel: cleanText(state.wealthLevel, 120),
    incomeSources: cleanText(state.incomeSources, 500),
    generateLivingTransactions: state.generateLivingTransactions === true,
    commonCurrencies: (state.commonCurrencies || []).filter((currency, index, all) => WALLET_CURRENCIES.includes(currency) && currency !== state.primaryCurrency && all.indexOf(currency) === index),
    creditEnabled: state.creditEnabled === true,
    creditMaskedNumber: state.creditMaskedNumber || undefined,
    creditDebts: Object.fromEntries(WALLET_CURRENCIES.map(currency => [currency, roundWalletMoney(Math.max(0, Number(state.creditDebts?.[currency]) || 0), currency)])),
    lastLivingRefreshAt: state.lastLivingRefreshAt,
    roleAssetsInitialized: state.roleAssetsInitialized === true,
  };
}

export function createDefaultWalletState(): WalletState {
  const now = new Date().toISOString();
  const card = createDefaultWalletCard(now);
  return {
    balance: DEFAULT_WALLET_BALANCE,
    cards: [card],
    transactions: [{
      id: "wallet_initial_balance",
      cardId: WALLET_BALANCE_ACCOUNT_ID,
      accountType: "balance",
      title: "初始余额",
      amount: DEFAULT_WALLET_BALANCE,
      kind: "transfer_in",
      category: "初始化",
      createdAt: now,
      detail: "系统自动创建余额账户",
      balanceAfter: DEFAULT_WALLET_BALANCE,
    }],
    defaultCardId: card.id,
    updatedAt: now,
    currencyBalances: {},
    primaryCurrency: "CNY",
    displayCurrency: "CNY",
    autoConvertReceived: false,
  };
}

function migrateLegacyParsedState(parsed: Record<string, unknown>, preserveAccounts = false): WalletState {
  const now = new Date().toISOString();
  const rawCards = Array.isArray(parsed.cards)
    ? parsed.cards.map(normalizeCard).filter((card): card is WalletCard => Boolean(card))
    : [];
  const legacyBalanceCard = rawCards.find(card => card.id === LEGACY_DEFAULT_WALLET_CARD_ID || card.title === "默认余额卡");
  const explicitBalance = normalizeMoney(parsed.balance);
  const balance = typeof parsed.balance === "number" || typeof parsed.balance === "string"
    ? explicitBalance
    : normalizeMoney(legacyBalanceCard?.balance ?? 0);
  const cards = rawCards.filter(card => card.id !== LEGACY_DEFAULT_WALLET_CARD_ID && card.title !== "默认余额卡");
  const normalizedCards = cards.length > 0 ? cards : [createDefaultWalletCard(now)];
  const transactions = Array.isArray(parsed.transactions)
    ? parsed.transactions.map(normalizeTransaction).filter((transaction): transaction is WalletTransaction => Boolean(transaction))
    : [];
  const defaultCardId = cleanText(parsed.defaultCardId, 120);
  return normalizeWalletState({
    customAccounts: parsed.customAccounts as WalletState["customAccounts"],
    preferredCustomAccountId:typeof parsed.preferredCustomAccountId==="string"?parsed.preferredCustomAccountId:undefined,
    financeEpoch: parsed.financeEpoch as WalletState["financeEpoch"], resetAt: parsed.resetAt as WalletState["resetAt"],
    fixedRules: parsed.fixedRules as WalletState["fixedRules"], fixedSettlements: parsed.fixedSettlements as WalletState["fixedSettlements"],
    fixedDebtBalances: parsed.fixedDebtBalances as WalletState["fixedDebtBalances"], processedReferences: parsed.processedReferences as WalletState["processedReferences"], blockedMessageIds: parsed.blockedMessageIds as WalletState["blockedMessageIds"],
    balance,
    cards: normalizedCards,
    transactions,
    defaultCardId: normalizedCards.some(card => card.id === defaultCardId) ? defaultCardId : normalizedCards[0].id,
    updatedAt: cleanText(parsed.updatedAt, 80) || now,
    currencyBalances: parsed.currencyBalances && typeof parsed.currencyBalances === "object" ? parsed.currencyBalances as WalletState["currencyBalances"] : {},
    primaryCurrency: walletCurrency(parsed.primaryCurrency),
    displayCurrency: walletCurrency(parsed.displayCurrency),
    autoConvertReceived: parsed.autoConvertReceived === true,
    wealthLevel: cleanText(parsed.wealthLevel, 120),
    incomeSources: cleanText(parsed.incomeSources, 500),
    generateLivingTransactions: parsed.generateLivingTransactions === true,
    commonCurrencies: Array.isArray(parsed.commonCurrencies) ? parsed.commonCurrencies as WalletCurrency[] : [],
    creditEnabled: parsed.creditEnabled === true,
    creditMaskedNumber: cleanText(parsed.creditMaskedNumber, 40) || undefined,
    creditDebts: parsed.creditDebts && typeof parsed.creditDebts === "object" ? parsed.creditDebts as WalletState["creditDebts"] : {},
    lastLivingRefreshAt: cleanText(parsed.lastLivingRefreshAt, 80) || undefined,
    roleAssetsInitialized: parsed.roleAssetsInitialized === true,
  }, preserveAccounts);
}

export function loadWalletState(ownerId?: string, userIdentityId?: string): WalletState {
  if (typeof window === "undefined") return createDefaultWalletState();
  try {
    const raw = kvGet(walletKey(ownerId, userIdentityId));
    if (!raw) {
      const next = createDefaultWalletState();
      if (ownerId) { next.balance = 0; next.transactions = []; next.primaryCurrency = "KRW"; next.displayCurrency = "KRW"; next.cards[0].bankLabel = DEFAULT_WALLET_BANKS.KRW; }
      return saveWalletState(next, ownerId, userIdentityId);
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const next = migrateLegacyParsedState(parsed, Boolean(ownerId));
    if (!("balance" in parsed) || (Array.isArray(parsed.cards) && parsed.cards.some((card: WalletCard | null) => card && !card.currency && card.balance > 0))) saveWalletState(next, ownerId, userIdentityId);
    return next;
  } catch {
    const next = createDefaultWalletState();
    if (ownerId) { next.balance = 0; next.transactions = []; next.primaryCurrency = "KRW"; next.displayCurrency = "KRW"; next.cards[0].bankLabel = DEFAULT_WALLET_BANKS.KRW; }
    return saveWalletState(next, ownerId, userIdentityId);
  }
}

/** Read the exact local wallet revision without creating a fallback ledger or
 * silently replacing invalid data. Historical settlement requires hydration.
 */
export function loadHistoricalWalletRevision(ownerId: string): {state:WalletState;revision:string} {
  if (!isKvHydrated()) throw new Error("本地资产数据尚未完成读取，请稍后重试。");
  const revision=kvGet(walletKey(ownerId));
  if (!revision) throw new Error("请先初始化角色资产，再回忆旧账单。");
  try {
    const parsed=JSON.parse(revision);
    if (!parsed || typeof parsed!=="object" || Array.isArray(parsed) || !Array.isArray(parsed.cards) ||
      !parsed.cards.length || !parsed.cards.every(normalizeCard) || !Array.isArray(parsed.transactions) ||
      !parsed.transactions.every(normalizeTransaction)) throw new Error("无效账本");
    return {state:migrateLegacyParsedState(parsed,true),revision};
  } catch { throw new Error("资产账本格式异常，为保护原数据，未执行回忆结算。"); }
}

/** No optimistic wallet/cache change: the historical settlement is published
 * and subscribers notified only after the compare-and-write transaction commits.
 */
export async function saveHistoricalWalletState(state:WalletState,ownerId:string,expectedRevision:string):Promise<WalletState> {
  const next=normalizeWalletState({...state,updatedAt:new Date().toISOString()},true);
  await kvCommitIfUnchanged(walletKey(ownerId),expectedRevision,serializeWalletRevision(next,expectedRevision));
  if (typeof window !== "undefined") {
    try { window.dispatchEvent(new CustomEvent(WALLET_UPDATED_EVENT,{detail:{ownerId,state:next}})); }
    catch (error) { console.warn("[Wallet] historical commit notification failed",error); }
  }
  return next;
}

/** Captured with the wallet snapshot *before* asking the model. */
export function captureWalletRevision(ownerId?:string,userIdentityId?:string):string|null {
  if(!isKvHydrated())throw Error("本地钱包尚未就绪，未生成记录。");
  return kvGet(walletKey(ownerId,userIdentityId));
}
export async function saveGeneratedCustomWalletState(state:WalletState,ownerId:string|undefined,userIdentityId:string|undefined,expectedRevision:string|null):Promise<WalletState>{
  const next=normalizeWalletState({...state,updatedAt:new Date().toISOString()},Boolean(ownerId));
  await kvCommitIfUnchanged(walletKey(ownerId,userIdentityId),expectedRevision,serializeWalletRevision(next,expectedRevision),"钱包在生成期间已变更，本次生成未写入。");
  if(typeof window!=="undefined"){
    try{window.dispatchEvent(new CustomEvent(WALLET_UPDATED_EVENT,{detail:{ownerId,userIdentityId,state:next}}));}
    catch(error){console.warn("[Wallet] generated currency update notification failed",error);}
  }
  return next;
}

/** Reconcile old pending cards against durable ledger evidence, including a
 * credit that survived before its corresponding message status was saved. */
export async function assertRetryCardsUnsettled(cards: readonly { id: string; mediaType?: string; mediaData?: {customCurrencyId?:string;walletCustomMoney?:WalletCustomMoney;walletTransactionId?:string} }[]): Promise<void> {
  if (!cards.length) return;
  const refs = new Map(cards.map(card => [card.id, card.mediaType]));
  const settled = (ref: unknown, payment: boolean) => {
    if (typeof ref !== "string") return false;
    if (payment) return refs.get(ref) === "payment_request";
    return refs.has(ref) || [...refs.keys()].some(id => ref === id + ":refund" || ref.startsWith(id + ":claim:"));
  };
  for (const { value } of await readPersistedWalletRecords()) {
    let state: Pick<WalletState, "transactions" | "processedReferences" | "customAccounts">;
    try { state = JSON.parse(value); } catch { throw new ChatWalletRetryBlockedError("无法读取钱包交易凭据，原回复已保留。"); }
    if (!state || !Array.isArray(state.transactions)) throw new ChatWalletRetryBlockedError("无法读取钱包交易凭据，原回复已保留。");
    if (cards.some(card => card.mediaData?.walletCustomMoney || card.mediaData?.customCurrencyId || isCustomChatDebitId(card.mediaData?.walletTransactionId))
        && !validRawCustomEvidence(state.customAccounts)) throw new ChatWalletRetryBlockedError("自定义货币扣款凭据异常，原回复已保留。");
    if (state.transactions.some(tx => tx && (
        (tx.kind === "payment" && settled(tx.relatedMessageId, true))
        || (tx.amount > 0 && !tx.credit && settled(tx.relatedMessageId, false))))
      || normalizeWalletCustomAccounts(state.customAccounts).some(account => account.entries.some(row => row.chat?.action !== "send" && settled(row.chat?.messageId, false)))
      || Object.keys(state.processedReferences || {}).some(key => ["custom-claim:message:","custom-refund:message:"].some(prefix => key.startsWith(prefix) && settled(key.slice(prefix.length).split(":debit:")[0], false)))
      || Object.keys(state.processedReferences || {}).some(key => key.startsWith("credit:message:")
        ? settled(key.slice("credit:message:".length), false)
        : key.startsWith("payment:message:") && settled(key.slice("payment:message:".length), true)))
      throw new ChatWalletRetryBlockedError("原回复已有领取、退款或代付流水，已保留原回复和流水。");
  }
}

/** Stage all affected character ledgers without publishing a partial retry. */
export function createChatRetryWalletPlan() {
  const ledgers = new Map<string, {state: WalletState; revision: string}>();
  function ledger(ownerId?: string) {
    if (!ownerId) throw new Error("找不到付款角色，原回复已保留。");
    let entry = ledgers.get(ownerId);
    if (!entry) {
      entry = loadHistoricalWalletRevision(ownerId);
      ledgers.set(ownerId, entry);
    }
    return entry;
  }
  return {
    pay(input: WalletLedgerInput) {
      const entry = ledger(input.ownerId);
      const result = planWalletPayment(entry.state, input);
      if (!result.ok || !result.transaction || !result.changed) throw new Error(result.error || "新卡片交易已存在，请重新尝试。");
      entry.state = result.state;
      return result;
    },
    payCustom(input: ChatCustomDebitInput) {
      assertReadableCustomWallet(input);
      const entry = ledger(input.ownerId);
      const result = planChatCustomDebit(entry.state, input);
      if (!result.ok || !result.debitId || !result.changed) throw new Error(result.error || "新卡片交易已存在，请重新尝试。");
      entry.state = result.state;
      return result;
    },
    refund(ownerId: string, messageId: string, debitId: string, expectedCustomMoney?:WalletCustomMoney) {
      if (expectedCustomMoney || isCustomChatDebitId(debitId)) assertReadableCustomWallet({ownerId});
      const entry = ledger(ownerId);
      const state = entry.state;
      const customAccount = state.customAccounts?.find(c => c.entries.some(row => row.id === debitId && row.chat?.messageId === messageId && row.chat.action === "send"));
      if (customAccount) {
        const debit = customAccount.entries.find(row => row.id === debitId)!;
        const restored = customAccount.balanceMinor - debit.amountMinor;
        const proof = normalizeWalletCustomMoney(expectedCustomMoney);
        if (!debit.chat?.money || !proof || !sameChatCustomMoney(debit.chat.money,proof) || debit.chat.groupAwards?.length || debit.chat.groupReturned ||
            debit.amountMinor !== -debit.chat.money.amountMinor || !Number.isSafeInteger(restored))
          throw new Error("无法核对原自定义货币扣款，原回复已保留。");
        entry.state = {
          ...state,
          customAccounts: state.customAccounts!.map(account => account.id !== customAccount.id ? account : {
            ...account, balanceMinor: restored, entries: account.entries.filter(row => row.id !== debitId),
          }),
          processedReferences: { ...state.processedReferences, ["canceled:message:" + messageId]: {
            id: debitId, amount: 0, kind: "payment", cardId: customAccount.id, accountType: "balance",
          } },
        };
        return;
      }
      if (expectedCustomMoney || isCustomChatDebitId(debitId)) throw new Error("未找到自定义货币原扣款，原回复已保留。");
      const debit = state.transactions.find(tx => tx.id === debitId && tx.relatedMessageId === messageId && tx.kind === "payment");
      if (!debit || debit.credit || !(debit.amount < 0) || !debit.currency || !state.cards.some(card => card.id === debit.cardId))
        throw new Error("无法核对原扣款账户，原回复已保留。");
      const result = planWalletCredit(state, {ownerId, amount: -debit.amount, currency: debit.currency,
        sourceCurrency: debit.currency, accountId: debit.cardId, relatedMessageId: messageId + ":refund",
        title: "撤销", kind: "refund"});
      if (!result.ok || !result.transaction || !result.changed) throw new Error(result.error || "该笔款项已处理，请刷新后重试。");
      // A replaced, unclaimed virtual card no longer happened in chat. Restore
      // its actual debit balance but never expose either canceled ledger row.
      // Keep only the existing minimal dedup receipt format so a retry/replay
      // cannot pay or cancel the same original transaction twice.
      const reversal = result.transaction;
      const receipts = walletResetReceipts({ ...state, transactions: [debit, reversal] });
      receipts["canceled:message:" + messageId] = receipts["payment:message:" + messageId];
      entry.state = {
        ...result.state,
        transactions: state.transactions.filter(tx => tx.id !== debit.id),
        processedReferences: receipts,
      };
    },
    edits() { return Array.from(ledgers, ([ownerId, {revision, state}]) => {
      const value = normalizeWalletState({...state, updatedAt: new Date().toISOString()}, true);
      return {key: walletKey(ownerId), expected: revision, value: serializeWalletRevision(value,revision)};
    }); },
    notify() {
      for (const [ownerId] of ledgers) window.dispatchEvent(new CustomEvent(WALLET_UPDATED_EVENT, {detail: {ownerId, state: loadWalletState(ownerId)}}));
    }
  };
}

/** Preserve unsupported imported currency payloads on unrelated fiat writes rather than
 * silently replacing them with the safe display projection. Valid old wallets bypass this. */
function serializeWalletRevision(next:WalletState, raw:string|null):string {
  if(raw?.includes('"customAccounts"')){
    let old:WalletState|undefined;
    try{ old=JSON.parse(raw); } catch { /* original legacy recovery handles invalid JSON */ }
    if(old && old.customAccounts!=null){
      const supported=normalizeWalletCustomAccounts(old.customAccounts);
      if(!validRawCustomEvidence(old.customAccounts)){
        if(JSON.stringify(next.customAccounts??[])!==JSON.stringify(supported))throw Error("导入的自定义账本有无法识别的记录，保留原数据，未修改。");
        return JSON.stringify({...next,customAccounts:old.customAccounts,preferredCustomAccountId:old.preferredCustomAccountId});
      }
    }
  }
  return JSON.stringify(next);
}
export function saveWalletState(state: WalletState, ownerId?: string, userIdentityId?: string, replaceEpoch = false): WalletState {
  return persistWallet(state, ownerId, userIdentityId, replaceEpoch, false);
}
function persistWallet(state:WalletState, ownerId:string|undefined, userIdentityId:string|undefined, replaceEpoch:boolean, customEdit:boolean):WalletState {
  const raw=kvGet(walletKey(ownerId,userIdentityId));
  if(raw && !customEdit && !replaceEpoch){
    // Preserve independent-ledger writes performed since a settings view opened.
    // A malformed legacy record is handled by the existing recovery path.
    let latest:WalletState|undefined;
    try {latest=JSON.parse(raw)} catch { /* fall through */ }
    if(latest){
      const protectedRefs=Object.fromEntries(Object.entries(latest.processedReferences ?? {}).filter(([key])=>key.startsWith("custom-") || key.startsWith("canceled:message:")));
      state={...state,customAccounts:latest.customAccounts,preferredCustomAccountId:latest.preferredCustomAccountId,processedReferences:{...state.processedReferences,...protectedRefs}};
    }
  }
  if(raw&&!replaceEpoch){let epoch:string|undefined;try{epoch=JSON.parse(raw).financeEpoch;}catch{}if(epoch&&epoch!==state.financeEpoch)throw new Error("钱包已重置，旧操作没有写入，请重新打开后重试。");}
  const next = normalizeWalletState({ ...state, updatedAt: new Date().toISOString() }, Boolean(ownerId));
  kvSet(walletKey(ownerId, userIdentityId), serializeWalletRevision(next,raw));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(WALLET_UPDATED_EVENT, { detail: { ownerId, userIdentityId: ownerId ? undefined : userIdentityId || getActiveUserWalletIdentityId(), state: next } }));
  }
  return next;
}

export function formatWalletAmount(amount: number): string {
  const safeAmount = normalizeMoney(amount);
  return `¥${safeAmount.toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function getWalletBalance(state: WalletState): number {
  return normalizeMoney(state.balance);
}

export function getWalletTotalBalance(state: WalletState): number {
  return normalizeMoney(state.balance);
}

export function createWalletCard(input?: Partial<Pick<WalletCard, "title" | "bankLabel" | "maskedNumber" | "cardStyle" | "balance" | "note" | "accentLabel">>): WalletState {
  const current = loadWalletState();
  const now = new Date().toISOString();
  const card: WalletCard = {
    id: generateWalletId("wallet_card"),
    title: cleanText(input?.title, 80) || "储蓄卡",
    bankLabel: cleanText(input?.bankLabel, 80) || "CHAT WALLET",
    maskedNumber: cleanText(input?.maskedNumber, 40) || `**** **** **** ${String(Math.floor(Math.random() * 10000)).padStart(4, "0")}`,
    cardStyle: input?.cardStyle === "graphite" || input?.cardStyle === "silver" ? input.cardStyle : "obsidian",
    balance: normalizeMoney(input?.balance),
    note: cleanText(input?.note, 240),
    accentLabel: cleanText(input?.accentLabel, 24) || "储蓄",
    isDefault: current.cards.length === 0,
    createdAt: now,
    updatedAt: now,
  };
  return saveWalletState({
    ...current,
    cards: [card, ...current.cards],
    defaultCardId: current.cards.length === 0 ? card.id : current.defaultCardId,
  });
}

export function deleteWalletCard(cardId: string): { ok: boolean; state: WalletState; error?: string } {
  const current = loadWalletState();
  if (current.cards.length <= 1) {
    return { ok: false, state: current, error: "至少需要保留一张银行卡。" };
  }
  if ((current.cards.find(card => card.id === cardId)?.balance ?? 0) > 0) {
    return { ok: false, state: current, error: "请先转出该卡余额，再删除银行卡。" };
  }
  const nextCards = current.cards.filter(card => card.id !== cardId);
  if (nextCards.length === current.cards.length) return { ok: false, state: current, error: "未找到这张卡。" };
  const defaultCardId = current.defaultCardId === cardId ? nextCards[0].id : current.defaultCardId;
  const next = saveWalletState({
    ...current,
    cards: nextCards,
    defaultCardId,
    transactions: current.transactions,
  });
  return { ok: true, state: next };
}

export function setDefaultWalletCard(cardId: string): WalletState {
  const current = loadWalletState();
  if (!current.cards.some(card => card.id === cardId)) return current;
  return saveWalletState({ ...current, defaultCardId: cardId });
}

function createTransaction(input: {
  accountId: string;
  accountType: WalletAccountType;
  title: string;
  amount: number;
  kind: WalletTransaction["kind"];
  category: string;
  detail: string;
  balanceAfter: number;
  relatedOrderId?: string;
}): WalletTransaction {
  return {
    id: generateWalletId("wallet_tx"),
    cardId: input.accountId,
    accountType: input.accountType,
    title: cleanText(input.title, 120),
    amount: normalizeSignedMoney(input.amount),
    kind: input.kind,
    category: cleanText(input.category, 80),
    createdAt: new Date().toISOString(),
    detail: cleanText(input.detail, 400),
    balanceAfter: normalizeMoney(input.balanceAfter),
    relatedOrderId: cleanText(input.relatedOrderId, 120) || undefined,
  };
}

export function transferCardToWalletBalance(cardId: string, amount: number): { ok: boolean; state: WalletState; transactions?: WalletTransaction[]; error?: string } {
  const current = loadWalletState();
  const transferAmount = normalizeMoney(amount);
  if (transferAmount <= 0) return { ok: false, state: current, error: "转入金额需要大于 0。" };
  const card = current.cards.find(item => item.id === cardId);
  if (!card) return { ok: false, state: current, error: "未找到这张银行卡。" };
  if (normalizeMoney(card.balance) < transferAmount) {
    return { ok: false, state: current, error: "该银行卡余额不足，无法转入余额。" };
  }
  const now = new Date().toISOString();
  const balanceAfter = normalizeMoney(current.balance + transferAmount);
  const cardBalanceAfter = normalizeMoney(card.balance - transferAmount);
  const balanceTransaction = createTransaction({
    accountId: WALLET_BALANCE_ACCOUNT_ID,
    accountType: "balance",
    title: "银行卡转入余额",
    amount: transferAmount,
    kind: "transfer_in",
    category: "转入",
    detail: `${card.title} 转入余额 ${formatWalletAmount(transferAmount)}`,
    balanceAfter,
  });
  const cardTransaction = createTransaction({
    accountId: card.id,
    accountType: "card",
    title: "转入余额",
    amount: -transferAmount,
    kind: "transfer_out",
    category: "转入余额",
    detail: `转入余额 ${formatWalletAmount(transferAmount)}`,
    balanceAfter: cardBalanceAfter,
  });
  const next = saveWalletState({
    ...current,
    balance: balanceAfter,
    cards: current.cards.map(item => item.id === card.id ? { ...item, balance: cardBalanceAfter, updatedAt: now } : item),
    transactions: [balanceTransaction, cardTransaction, ...current.transactions],
  });
  return { ok: true, state: next, transactions: [balanceTransaction, cardTransaction] };
}

export function transferWalletBalanceToCard(cardId: string, amount: number): { ok: boolean; state: WalletState; transactions?: WalletTransaction[]; error?: string } {
  const current = loadWalletState();
  const transferAmount = normalizeMoney(amount);
  if (transferAmount <= 0) return { ok: false, state: current, error: "提现金额需要大于 0。" };
  const card = current.cards.find(item => item.id === cardId);
  if (!card) return { ok: false, state: current, error: "未找到这张银行卡。" };
  if (normalizeMoney(current.balance) < transferAmount) {
    return { ok: false, state: current, error: "余额不足，无法提现。" };
  }
  const now = new Date().toISOString();
  const balanceAfter = normalizeMoney(current.balance - transferAmount);
  const cardBalanceAfter = normalizeMoney(card.balance + transferAmount);
  const balanceTransaction = createTransaction({
    accountId: WALLET_BALANCE_ACCOUNT_ID,
    accountType: "balance",
    title: "提现到银行卡",
    amount: -transferAmount,
    kind: "transfer_out",
    category: "提现",
    detail: `提现到 ${card.title} ${formatWalletAmount(transferAmount)}`,
    balanceAfter,
  });
  const cardTransaction = createTransaction({
    accountId: card.id,
    accountType: "card",
    title: "余额提现到账",
    amount: transferAmount,
    kind: "transfer_in",
    category: "提现",
    detail: `余额提现到账 ${formatWalletAmount(transferAmount)}`,
    balanceAfter: cardBalanceAfter,
  });
  const next = saveWalletState({
    ...current,
    balance: balanceAfter,
    cards: current.cards.map(item => item.id === card.id ? { ...item, balance: cardBalanceAfter, updatedAt: now } : item),
    transactions: [balanceTransaction, cardTransaction, ...current.transactions],
  });
  return { ok: true, state: next, transactions: [balanceTransaction, cardTransaction] };
}

export function adjustWalletCardAccount(
  cardId: string,
  amount: number,
  direction: "in" | "out",
): { ok: boolean; state: WalletState; transaction?: WalletTransaction; error?: string } {
  const current = loadWalletState();
  const transferAmount = normalizeMoney(amount);
  if (transferAmount <= 0) return { ok: false, state: current, error: "金额需要大于 0。" };
  const card = current.cards.find(item => item.id === cardId);
  if (!card) return { ok: false, state: current, error: "未找到这张银行卡。" };
  const signedAmount = direction === "in" ? transferAmount : -transferAmount;
  const balanceAfter = normalizeMoney(card.balance + signedAmount);
  if (direction === "out" && normalizeMoney(card.balance) < transferAmount) {
    return { ok: false, state: current, error: "该银行卡余额不足，无法转出账户。" };
  }
  const now = new Date().toISOString();
  const transaction = createTransaction({
    accountId: card.id,
    accountType: "card",
    title: direction === "in" ? "转入账户" : "转出账户",
    amount: signedAmount,
    kind: direction === "in" ? "transfer_in" : "transfer_out",
    category: "银行卡账户",
    detail: `${card.title} ${direction === "in" ? "转入账户" : "转出账户"} ${formatWalletAmount(transferAmount)}`,
    balanceAfter,
  });
  const next = saveWalletState({
    ...current,
    cards: current.cards.map(item => item.id === card.id ? { ...item, balance: balanceAfter, updatedAt: now } : item),
    transactions: [transaction, ...current.transactions],
  });
  return { ok: true, state: next, transaction };
}

export function creditWalletBalance(amount: number, title: string, detail: string, category = "余额"): WalletPaymentResult {
  return recordWalletCredit({ currency: "CNY", amount, title, detail, category });
}

export function payWithWalletAccount(input: WalletPaymentInput): WalletPaymentResult {
  return recordWalletPayment({ currency: "CNY", amount: input.amount, title: input.title, detail: input.detail, category: input.category, relatedOrderId: input.relatedOrderId });
}

export function payWithWalletBalance(input: Omit<WalletPaymentInput, "accountId" | "cardId">): WalletPaymentResult {
  return payWithWalletAccount({ ...input, accountId: WALLET_BALANCE_ACCOUNT_ID });
}

export function payWithWalletCard(input: WalletPaymentInput): WalletPaymentResult {
  return payWithWalletAccount({ ...input, accountId: input.cardId || input.accountId });
}

export function getWalletCurrencyBalance(state: WalletState, currency: WalletCurrency): number {
  return currency === "CNY" ? normalizeMoney(state.balance) : state.currencyBalances?.[currency] ?? 0;
}

export function getWalletAccountBalance(state: WalletState, cardId: string, currency: WalletCurrency): number {
  if (cardId === state.defaultCardId || cardId === WALLET_BALANCE_ACCOUNT_ID) {
    return Math.max(0, roundWalletMoney(getWalletCurrencyBalance(state, currency) - walletAllocatedBalance(state, currency), currency));
  }
  const card = state.cards.find(item => item.id === cardId);
  return card?.currency === currency ? card.balance : 0;
}

export function getWalletAssetEstimate(state: WalletState, currency: WalletCurrency = state.displayCurrency): number {
  const customCny=(state.customAccounts || []).reduce((sum,c)=>sum+(c.rate===null?0:c.balanceMinor/10**c.digits*c.rate),0);
  return roundWalletMoney(WALLET_CURRENCIES.reduce((sum, item) => sum + (getWalletCurrencyBalance(state, item) - (state.creditDebts?.[item] || 0) - (state.fixedRules||[]).filter(r=>r.kind==="debt"&&r.debtTarget==="loan"&&r.currency===item).reduce((sum,r)=>sum+(state.fixedDebtBalances?.[r.id]??r.principal??0),0)) * WALLET_REFERENCE_RATES[item] / WALLET_REFERENCE_RATES[currency], customCny / WALLET_REFERENCE_RATES[currency]), currency);
}

export type WalletLedgerInput = {
  expectedEpoch?: string;
  ownerId?: string;
  userIdentityId?: string;
  currency: WalletCurrency;
  amount: number;
  title: string;
  detail?: string;
  category?: string;
  relatedOrderId?: string;
  relatedMessageId?: string;
  sourceCurrency?: WalletCurrency;
  accountId?: string;
  kind?: WalletTransaction["kind"];
  createdAt?: string;
  source?: WalletTransaction["source"];
  credit?: boolean;
};

function isCanceledWalletReference(state: Pick<WalletState,"processedReferences">, reference: string | undefined): boolean {
  if (!reference) return false;
  const receipts=state.processedReferences;
  if (!receipts) return false;
  const messageId=reference.endsWith(":refund") ? reference.slice(0,-":refund".length) : reference.split(":claim:")[0];
  return Boolean(receipts["canceled:message:" + reference] || receipts["canceled:message:" + messageId]);
}

/** Read the original character's technical cancellation marker without
 * initializing a wallet or adding a visible record. Restoring an old chat
 * backup cannot make its canceled card collectible again. */
export function isCanceledChatWalletCard(ownerId: string | undefined, messageId: string, debitId?: string): boolean {
  if (!ownerId) return false;
  const raw=kvGet(walletKey(ownerId));
  if (!raw) return false;
  try {
    const state=JSON.parse(raw) as Pick<WalletState,"processedReferences">;
    return isCanceledWalletReference(state, messageId) || Boolean(debitId && Object.entries(state.processedReferences || {})
      .some(([key,receipt])=>key.startsWith("canceled:message:") && receipt.id===debitId));
  } catch { return true; }
}

export function recordWalletPayment(input: WalletLedgerInput): WalletPaymentResult {
  const result = planWalletPayment(loadWalletState(input.ownerId, input.userIdentityId), input);
  if (!result.ok || !result.transaction || !result.changed) return result;
  return { ok: true, transaction: result.transaction, state: saveWalletState(result.state, input.ownerId, input.userIdentityId) };
}

/** Calculate on an isolated ledger; callers decide when to publish the result. */
function planWalletPayment(state: WalletState, input: WalletLedgerInput): WalletPaymentResult & {changed?: boolean} {
  if(!WALLET_CURRENCIES.includes(input.currency) || (input.sourceCurrency && !WALLET_CURRENCIES.includes(input.sourceCurrency)))return {ok:false,state,error:"此币种不支持自动收付款。"};
  if (isCanceledWalletReference(state,input.relatedMessageId)) return {ok:false,state,error:"这张聊天卡片已经重回撤销。"};
  const receipt=findWalletReceipt(state,input,"payment");if(receipt)return {ok:true,state,transaction:receipt};
  const obsolete=walletObsoleteInput(state,input);if(obsolete)return {ok:false,state,error:obsolete};
  const originalAmount = roundWalletMoney(input.amount, input.currency);
  if (!Number.isFinite(originalAmount) || originalAmount <= 0) return { ok: false, state, error: "付款金额无效。" };
  if (input.relatedOrderId) {
    const existing = state.transactions.find(tx => tx.relatedOrderId === input.relatedOrderId && tx.kind === "payment");
    if (existing) return { ok: true, state, transaction: existing };
  }
  if (input.relatedMessageId) {
    const existing = state.transactions.find(tx => tx.relatedMessageId === input.relatedMessageId && tx.kind === "payment");
    if (existing) return { ok: true, state, transaction: existing };
  }
  const explicitId = input.accountId === WALLET_BALANCE_ACCOUNT_ID ? state.defaultCardId : input.accountId;
  const selected = explicitId ? state.cards.find(card => card.id === explicitId) : undefined;
  if (explicitId && !selected && !(input.credit && explicitId === "wallet_credit_card")) {
    return { ok: false, state, error: "未找到付款银行卡。" };
  }
  if (input.credit && !state.creditEnabled) return { ok: false, state, error: "尚未开通信用卡。" };
  if (input.credit && state.creditEnabled) {
    const debt = roundWalletMoney((state.creditDebts?.[input.currency] || 0) + originalAmount, input.currency);
    const transaction: WalletTransaction = { id: generateWalletId("wallet_tx"), cardId: "wallet_credit_card", accountType: "card", title: input.title, amount: originalAmount, currency: input.currency, credit: true, source: input.source || "app", kind: "payment", category: input.category || "信用卡消费", createdAt: validWalletDate(input.createdAt), detail: input.detail || "", balanceAfter: debt, relatedOrderId: input.relatedOrderId, relatedMessageId: input.relatedMessageId };
    return { ok: true, changed: true, state: { ...state, creditDebts: { ...state.creditDebts, [input.currency]: debt }, transactions: [transaction, ...state.transactions] }, transaction };
  }
  const currencies = [...new Set([input.currency, state.primaryCurrency, ...WALLET_CURRENCIES])];
  const eligible = selected ? [selected] : state.cards;
  const candidates = (input.sourceCurrency ? [input.sourceCurrency] : currencies).flatMap(currency => {
    const amount = currency === input.currency ? originalAmount : exchangeWalletAmount(originalAmount, input.currency, currency);
    return eligible.map(card => ({ card, currency, amount }));
  });
  const choice = candidates.find(({ card, currency, amount }) => amount > 0 && getWalletAccountBalance(state, card.id, currency) >= amount);
  if (!choice) return { ok: false, state, error: "没有单个账户具备足够的可用余额。" };
  const { card, currency: source, amount: charged } = choice;
  const balanceAfter = roundWalletMoney(getWalletAccountBalance(state, card.id, source) - charged, source);
  const totalAfter = roundWalletMoney(getWalletCurrencyBalance(state, source) - charged, source);
  const transaction: WalletTransaction = {
    id: generateWalletId("wallet_tx"), cardId: card.id, accountType: "card",
    title: input.title, amount: -charged, currency: source, kind: "payment", category: input.category || "付款",
    createdAt: validWalletDate(input.createdAt), detail: input.detail || "", balanceAfter, source: input.source || "app",
    relatedOrderId: input.relatedOrderId, relatedMessageId: input.relatedMessageId,
    ...(source !== input.currency ? { originalCurrency: input.currency, originalAmount, exchangeRate: charged / originalAmount } : {}),
  };
  const next = {
    ...state,
    balance: source === "CNY" ? totalAfter : state.balance,
    currencyBalances: source !== "CNY" ? { ...state.currencyBalances, [source]: totalAfter } : state.currencyBalances,
    cards: state.cards.map(item => item.id === card.id && item.id !== state.defaultCardId ? { ...item, balance: balanceAfter } : item),
    transactions: [transaction, ...state.transactions],
  };
  return { ok: true, changed: true, state: next, transaction };
}

export function recordWalletCredit(input: WalletLedgerInput): WalletPaymentResult {
  const result = planWalletCredit(loadWalletState(input.ownerId, input.userIdentityId), input);
  if (!result.ok || !result.transaction || !result.changed) return result;
  return { ok: true, transaction: result.transaction, state: saveWalletState(result.state, input.ownerId, input.userIdentityId) };
}

/** Calculate on an isolated ledger; callers decide when to publish the result. */
function planWalletCredit(state: WalletState, input: WalletLedgerInput): WalletPaymentResult & {changed?: boolean} {
  if(!WALLET_CURRENCIES.includes(input.currency) || (input.sourceCurrency && !WALLET_CURRENCIES.includes(input.sourceCurrency)))return {ok:false,state,error:"此币种不支持自动收付款。"};
  if (isCanceledWalletReference(state,input.relatedMessageId)) return {ok:false,state,error:"这张聊天卡片已经重回撤销。"};
  const receipt=findWalletReceipt(state,input,"credit");if(receipt)return {ok:true,state,transaction:receipt};
  const obsolete=walletObsoleteInput(state,input);if(obsolete)return {ok:false,state,error:obsolete};
  const originalAmount = roundWalletMoney(input.amount, input.currency);
  if (!Number.isFinite(originalAmount) || originalAmount <= 0) return { ok: false, state, error: "入账金额无效。" };
  if (input.relatedMessageId) {
    const existing = state.transactions.find(tx => tx.relatedMessageId === input.relatedMessageId && tx.amount > 0);
    if (existing) return { ok: true, state, transaction: existing };
  }
  if(input.relatedOrderId){const old=state.transactions.find(t=>t.relatedOrderId===input.relatedOrderId&&t.amount>0&&!t.credit);if(old)return {ok:true,state,transaction:old};}
  const target = input.sourceCurrency ?? (state.autoConvertReceived ? state.primaryCurrency : input.currency);
  const credited = target === input.currency ? originalAmount : exchangeWalletAmount(originalAmount, input.currency, target);
  if (credited <= 0) return { ok: false, state, error: "换算后金额过小，无法入账。" };
  const card = input.accountId && input.accountId !== WALLET_BALANCE_ACCOUNT_ID
    ? state.cards.find(item => item.id === input.accountId) : state.cards[0];
  if (!card || (card.id !== state.defaultCardId && card.currency !== target)) return { ok: false, state, error: "未找到对应币种的入账账户。" };
  const balanceAfter = roundWalletMoney(getWalletAccountBalance(state, card.id, target) + credited, target);
  const totalAfter = roundWalletMoney(getWalletCurrencyBalance(state, target) + credited, target);
  const transaction: WalletTransaction = {
    id: generateWalletId("wallet_tx"), cardId: card.id, accountType: "card",
    title: input.title, amount: credited, currency: target, kind: input.kind || "transfer_in", category: input.category || "收入",
    createdAt: validWalletDate(input.createdAt), detail: input.detail || "", balanceAfter, source: input.source || "app",
    relatedOrderId: input.relatedOrderId, relatedMessageId: input.relatedMessageId,
    ...(target !== input.currency ? { originalCurrency: input.currency, originalAmount, exchangeRate: credited / originalAmount } : {}),
  };
  const next = {
    ...state,
    balance: target === "CNY" ? totalAfter : state.balance,
    currencyBalances: target !== "CNY" ? { ...state.currencyBalances, [target]: totalAfter } : state.currencyBalances,
    cards: state.cards.map(item => item.id === card.id && item.id !== state.defaultCardId ? { ...item, balance: balanceAfter } : item),
    transactions: [transaction, ...state.transactions],
  };
  return { ok: true, changed: true, state: next, transaction };
}

export function getWalletExchangeTargets(
  state: Pick<WalletState, "primaryCurrency" | "commonCurrencies">,
  from: WalletCurrency,
): WalletCurrency[] {
  syncCustomWalletCurrencies();
  return [...new Set([state.primaryCurrency, ...(state.commonCurrencies ?? []), ...WALLET_CURRENCIES])]
    .filter(currency => currency !== from && WALLET_CURRENCIES.includes(currency));
}

/** Single-ledger, atomic currency conversion within one owner's real wallet. */
export function convertWalletCurrency(input:{from:WalletCurrency;to:WalletCurrency;amount:number;ownerId?:string;userIdentityId?:string;requestId?:string}):WalletPaymentResult {
  const state=loadWalletState(input.ownerId,input.userIdentityId);
  const {from,to}=input;
  if (!WALLET_CURRENCIES.includes(from) || !getWalletExchangeTargets(state, from).includes(to)) {
    return { ok: false, state, error: "请选择与转出币种不同的受支持币种。" };
  }
  if(input.requestId){const old=state.transactions.find(t=>t.kind==="currency_exchange"&&t.relatedOrderId===input.requestId);if(old)return {ok:true,state,transaction:old};}
  if(input.requestId){const old=findWalletReceipt(state,{currency:from,amount:input.amount, title:"兑换",relatedOrderId:input.requestId},"exchange");if(old)return {ok:true,state,transaction:old};}
  if(!Number.isFinite(input.amount)||input.amount<=0) return {ok:false,state,error:"请输入有效兑换金额。"};
  const amount=roundWalletMoney(input.amount,from);
  const available=getWalletCurrencyBalance(state,from);
  if(amount<=0||amount>getWalletAccountBalance(state,state.defaultCardId,from)) return {ok:false,state,error:"金额超出默认账户该币种的可用余额。"};
  const received=exchangeWalletAmount(amount,from,to);
  if(!Number.isFinite(received)||received<=0)return {ok:false,state,error:"兑换结果过小，请增加金额。"};
  const sourceAfter=roundWalletMoney(available-amount,from);
  const targetAfter=roundWalletMoney(getWalletCurrencyBalance(state,to)+received,to);
  const balances={...state.currencyBalances,[from]:sourceAfter,[to]:targetAfter};
  const transaction:WalletTransaction={id:generateWalletId("wallet_fx"),cardId:state.defaultCardId,accountType:"balance",title:"货币兑换",amount:-amount,currency:from,kind:"currency_exchange",category:"货币兑换",source:"manual",createdAt:new Date().toISOString(),detail:`${formatCurrencyAmount(amount,from)} → ${formatCurrencyAmount(received,to)}（固定参考汇率）`,balanceAfter:roundWalletMoney(sourceAfter-walletAllocatedBalance(state,from),from),exchangeRate:received/amount,exchangeToCurrency:to,exchangeToAmount:received,relatedOrderId:input.requestId};
  const next=saveWalletState({...state,balance:from==="CNY"?sourceAfter:to==="CNY"?targetAfter:state.balance,currencyBalances:balances,transactions:[transaction,...state.transactions]},input.ownerId,input.userIdentityId);
  return {ok:true,state:next,transaction};
}

export function setWalletCurrencyBalance(currency: WalletCurrency, amount: number, ownerId?: string): WalletPaymentResult {
  const current = loadWalletState(ownerId);
  if(!WALLET_CURRENCIES.includes(currency))return {ok:false,state:current,error:"请选择受支持的结算币种。"};
  const desired = roundWalletMoney(amount, currency);
  if (!Number.isFinite(desired) || desired < 0) return { ok: false, state: current, error: "余额不能为负。" };
  const allocated = roundWalletMoney(walletAllocatedBalance(current, currency), currency);
  if (desired < allocated) return { ok: false, state: current, error: "金额不能低于其他账户已分配的余额。" };
  const before = currency === "CNY" ? current.balance : getWalletCurrencyBalance(current, currency);
  const delta = roundWalletMoney(desired - before, currency);
  if (delta === 0) return { ok: true, state: current };
  const transaction: WalletTransaction = {
    id: generateWalletId("wallet_tx"), cardId: current.defaultCardId, accountType: "card", source: "manual",
    title: "手动调整余额", amount: delta, currency, kind: "adjustment", category: "账户设置",
    createdAt: new Date().toISOString(), detail: `${currency} 余额调整`, balanceAfter: roundWalletMoney(desired - allocated, currency),
  };
  const next = saveWalletState({ ...current, balance: currency === "CNY" ? desired : current.balance,
    currencyBalances: currency !== "CNY" ? { ...current.currencyBalances, [currency]: desired } : current.currencyBalances,
    transactions: [transaction, ...current.transactions] }, ownerId);
  return { ok: true, state: next, transaction };
}

export function recordWalletManual(input: WalletLedgerInput & { direction: "in" | "out" }): WalletPaymentResult {
  const base = { ...input, source: "manual" as const };
  if (input.direction === "in") return recordWalletCredit({ ...base, sourceCurrency: input.currency });
  return recordWalletPayment(base);
}

export function repayWalletCredit(ownerId: string | undefined, currency: WalletCurrency, amount: number): WalletPaymentResult {
  const state = loadWalletState(ownerId);
  const debt = state.creditDebts?.[currency] || 0;
  const paid = roundWalletMoney(amount, currency);
  if (!state.creditEnabled || paid <= 0 || paid > debt) return { ok: false, state, error: "还款金额无效或超过欠款。" };
  const debit = recordWalletPayment({ ownerId, currency, amount: paid, title: "信用卡还款", detail: `从储蓄卡偿还 ${currency} 信用卡`, category: "信用卡还款", source: "manual" });
  if (!debit.ok) return debit;
  const remaining = roundWalletMoney(debt - paid, currency);
  const tx: WalletTransaction = { id: generateWalletId("wallet_tx"), cardId: "wallet_credit_card", accountType: "card", title: "信用卡还款", amount: -paid, currency, credit: true, source: "manual", kind: "transfer_out", category: "信用卡还款", createdAt: new Date().toISOString(), detail: `由储蓄卡还款 ${formatCurrencyAmount(paid, currency)}`, balanceAfter: remaining };
  const next = saveWalletState({ ...debit.state, creditDebts: { ...debit.state.creditDebts, [currency]: remaining }, transactions: [tx, ...debit.state.transactions] }, ownerId);
  return { ok: true, state: next, transaction: tx };
}

export function getWalletVisibleCurrencies(state: WalletState): WalletCurrency[] {
  const used = state.transactions.map(tx => tx.currency).filter((currency): currency is WalletCurrency => Boolean(currency));
  return WALLET_CURRENCIES.filter(currency => currency === state.primaryCurrency || state.commonCurrencies?.includes(currency) || getWalletCurrencyBalance(state, currency) !== 0 || (state.creditDebts?.[currency] || 0) !== 0 || used.includes(currency));
}


/** Minimal technical receipts survive a reset; no titles, descriptions, old balances or AI context. */
export function walletResetReceipts(state:WalletState):NonNullable<WalletState["processedReferences"]>{
 const receipts={...state.processedReferences};
 for(const tx of state.transactions){
  const kind=tx.kind==='currency_exchange'?'exchange':tx.kind==='payment'?'payment':tx.amount>0&&!tx.credit?'credit':undefined;
  if(!kind)continue;
  const receipt={id:tx.id,amount:tx.amount,currency:tx.currency,kind:tx.kind,credit:tx.credit,cardId:tx.cardId,accountType:tx.accountType};
  if(tx.relatedOrderId)receipts[`${kind}:order:${tx.relatedOrderId}`]=receipt;
  if(tx.relatedMessageId)receipts[`${kind}:message:${tx.relatedMessageId}`]=receipt;
 }
 for(const account of state.customAccounts || []) for(const row of account.entries){
  if(!row.chat)continue;
  const {action,messageId,debitId}=row.chat;
  receipts[customReceiptKey(action,messageId,debitId)]={id:row.id,cardId:account.id,amount:0,kind:action==="send"?"payment":action==="refund"?"refund":"transfer_in",accountType:"balance"};
 }
 return receipts;
}
function findWalletReceipt(state:WalletState,input:WalletLedgerInput,kind:string):WalletTransaction|undefined{
 const receipt=(input.relatedOrderId?state.processedReferences?.[`${kind}:order:${input.relatedOrderId}`]:undefined)||(input.relatedMessageId?state.processedReferences?.[`${kind}:message:${input.relatedMessageId}`]:undefined);
 if(!receipt)return;
 return {...receipt,title:'已处理交易',detail:'旧账本已处理，本次不重复结算',createdAt:state.resetAt||state.updatedAt,category:'交易凭证',source:'app',balanceAfter:receipt.credit?state.creditDebts?.[receipt.currency||'CNY']||0:getWalletCurrencyBalance(state,receipt.currency||'CNY')};
}
function walletObsoleteInput(state:WalletState,input:WalletLedgerInput):string|undefined{
 if(input.expectedEpoch!==undefined&&input.expectedEpoch!==(state.financeEpoch||''))return '钱包版本已变化，旧生成请求没有写入。';
 if(!state.resetAt||input.source==='generated'||input.source==='manual')return;
 const reset=Date.parse(state.resetAt),refs=[input.relatedMessageId,input.relatedOrderId].filter((v):v is string=>!!v);
 if(refs.some(ref=>(state.blockedMessageIds||[]).some(id=>ref===id||ref.startsWith(id+':'))))return '这是重置前的交易，不能写入新钱包。';
 if(input.createdAt&&Date.parse(input.createdAt)<reset)return '这是重置前的账务，不能写入新钱包。';
 if(refs.some(ref=>{const m=ref.match(/(?:^|[_:-])(\d{13})(?:[_:-]|$)/);return m&&Number(m[1])<reset;}))return '这是重置前的交易，不能写入新钱包。';
}

export type ChatCustomDebitInput = ChatWalletParty & {
  accountId: string; amount: number; messageId: string; recipient?: string; note: string; createdAt?: string;
  mediaType:"red_packet"|"transfer"; payerName:string; recipientName:string; cardNote?:string;
  group?:Pick<WalletCustomMoney,"groupId"|"groupRecipients"|"groupCount">;
};
type ChatCustomResult = {ok:boolean;state:WalletState;error?:string;changed?:boolean;debitId?:string;entryId?:string;money?:WalletCustomMoney};
const customReceiptKey = (action: "send"|"claim"|"refund", messageId: string, debitId?: string) =>
  `custom-${action}:message:${messageId}${debitId ? ":debit:" + debitId : ""}`;
const isCustomChatDebitId = (id:unknown) => typeof id === "string" && id.startsWith("custom_chat_");

/** A malformed imported proof must not disappear through normalization and
 * make a card collectible/refundable again. Keep this off the legacy path. */
function validRawCustomEvidence(raw:unknown):boolean {
  if (raw === undefined) return true;
  if (!Array.isArray(raw)) return false;
  const accounts=normalizeWalletCustomAccounts(raw);
  if (accounts.length!==raw.length) return false;
  const seen=new Set<string>();
  return raw.every((row,i) => row.entries.every((entry:WalletCustomEntry,j:number) => {
    const proof=accounts[i].entries[j]?.chat;
    if (!proof) return !Object.prototype.hasOwnProperty.call(entry,"chat") && !isCustomChatDebitId(entry.id);
    if (proof.action==="send" ? (entry.amountMinor!==-proof.money!.amountMinor || proof.money!.accountId!==row.id) : entry.amountMinor<=0) return false;
    const key=customReceiptKey(proof.action,proof.messageId,proof.debitId);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }));
}

/** An explicitly selected fictional denomination must not quietly fall back
 * to fiat if a partially imported/custom account can no longer load. */
export function assertWalletPreferredCurrencyReadable(ownerId?:string,userIdentityId?:string):void {
  const raw=kvGet(walletKey(ownerId,userIdentityId));
  if(!raw)return;
  let old:WalletState;
  try { old=JSON.parse(raw); } catch { return; } // preserve the longstanding legacy recovery behavior
  const preferred=old?.preferredCustomAccountId;
  if(preferred==null || preferred==="")return;
  if(typeof preferred!=="string" || !validRawCustomEvidence(old.customAccounts) || !normalizeWalletCustomAccounts(old.customAccounts).some(c=>c.id===preferred))
    throw Error("默认自定义货币账本无法读取，保留原数据，未使用法币替代。");
}

function assertReadableCustomWallet(party:ChatWalletParty):void {
  const raw=kvGet(walletKey(party.ownerId,party.userIdentityId));
  if (!raw) return;
  try {
    const value=JSON.parse(raw);
    const refs=value?.processedReferences;
    if (value && typeof value === "object" && !Array.isArray(value) && validRawCustomEvidence(value.customAccounts) &&
        (refs === undefined || (refs && typeof refs === "object" && !Array.isArray(refs) && Object.entries(refs).every(([key,receipt]) =>
          !/^custom-(send|claim|refund):message:/.test(key) || (receipt && typeof receipt === "object" && isCustomChatDebitId((receipt as WalletTransaction).id)))))) return;
  } catch { /* fail closed rather than initializing a new wallet */ }
  throw new Error("自定义货币账本凭据异常，未更改钱包或消息。");
}

function planChatCustomDebit(state:WalletState,input:ChatCustomDebitInput):ChatCustomResult {
  if (isCanceledWalletReference(state,input.messageId) || state.processedReferences?.[customReceiptKey("send",input.messageId)])
    return {ok:false,state,error:"该款项已经处理，不能重复扣款。"};
  const obsolete = walletObsoleteInput(state,{amount:input.amount,currency:state.primaryCurrency,title:input.note,relatedMessageId:input.messageId,createdAt:input.createdAt});
  if (obsolete) return {ok:false,state,error:obsolete};
  const accounts = state.customAccounts || [];
  const account = accounts.find(c => c.id === input.accountId);
  const money = account && customMoneyFromAccount(account,input.amount,input,input.recipient,input.group);
  if (!account || !money) return {ok:false,state,error:"未配置这个自定义币种，或金额不符合该币种小数位。"};
  const existing = accounts.flatMap(c => c.entries).find(row => row.chat?.messageId === input.messageId && row.chat.action === "send");
  if (existing) return existing.chat?.money && sameChatCustomMoney(existing.chat.money,money)
    ? {ok:true,state,debitId:existing.id,money} : {ok:false,state,error:"该款项已有不同的扣款凭据。"};
  if (account.balanceMinor < money.amountMinor) return {ok:false,state,error:`${money.name}余额不足。`};
  const entry:WalletCustomEntry={id:generateWalletId("custom_chat"),amountMinor:-money.amountMinor,createdAt:validWalletDate(input.createdAt),
    note:`${input.note}（${formatWalletCustomAmount(money,money.amountMinor)}）`,chat:{messageId:input.messageId,action:"send",money,
      mediaType:input.mediaType,payerName:input.payerName,recipientName:input.recipientName,note:input.cardNote}};
  return {ok:true,changed:true,debitId:entry.id,money,state:{...state,customAccounts:accounts.map(c => c.id !== account.id ? c : {
    ...c,balanceMinor:c.balanceMinor-money.amountMinor,entries:[entry,...c.entries],
  })}};
}

const notifyCustomWallet=(party:ChatWalletParty)=>{
  try {window.dispatchEvent(new CustomEvent(WALLET_UPDATED_EVENT,{detail:{...party,state:loadWalletState(party.ownerId,party.userIdentityId)}}));}
  catch(error){console.warn("[Wallet] custom payment notification failed",error);}
};

export function stageChatCustomPayment(input:ChatCustomDebitInput):ChatCustomResult & {edit?:WalletRetryEdit;notify?:()=>void} {
  assertReadableCustomWallet(input);
  const key=walletKey(input.ownerId,input.userIdentityId),revision=kvGet(key);
  const state=revision?migrateLegacyParsedState(JSON.parse(revision) as Record<string,unknown>,Boolean(input.ownerId)):createDefaultWalletState();
  if (!input.ownerId && !input.userIdentityId && getActiveUserWalletIdentityId()) return {ok:false,state,error:"无法确认原付款人。"};
  const result=planChatCustomDebit(state,input);
  if (!result.changed) return result;
  const next=normalizeWalletState({...result.state,updatedAt:new Date().toISOString()},Boolean(input.ownerId));
  return {...result,edit:{key,expected:revision,value:serializeWalletRevision(next,revision)},notify:()=>notifyCustomWallet({ownerId:input.ownerId,userIdentityId:input.userIdentityId})};
}

/** Plan both sides without publishing anything. Group claims commit this exact
 * pair of ledger revisions jointly with the card and the durable redo row. */
export function planCustomCardSettlement(input:ChatWalletParty & {
  money:WalletCustomMoney;messageId:string;debitId:string;action:"claim"|"refund"; actorName:string;createdAt:string;random?:()=>number;mediaType:"red_packet"|"transfer";
}):{edits:WalletRetryEdit[];entryId:string;amountMinor:number;awards:WalletCustomGroupAward[];notify:()=>void} {
  const money=normalizeWalletCustomMoney(input.money);
  if (!money) throw new Error("款项缺少有效的币种凭据。");
  const payer=chatWalletPartyFromKey(money.payer), actor=chatWalletPartyKey(input);
  if (!payer || (!payer.ownerId && !payer.userIdentityId && getActiveUserWalletIdentityId()) ||
    (!input.ownerId && !input.userIdentityId && getActiveUserWalletIdentityId())) throw new Error("无法确认原付款钱包或当前收款身份。");
  const packet=input.mediaType==="red_packet";
  if (input.action==="claim" ? !(money.groupRecipients?.includes(actor) || money.recipient===actor) :
      (money.groupRecipients ? actor!==money.payer : actor!==money.recipient)) throw new Error("当前聊天身份不能处理这笔款项。");
  const workspace=new Map<string,{party:ChatWalletParty;revision:string|null;state:WalletState;changed:boolean}>();
  const revisionOf=(party:ChatWalletParty)=>{
    const key=walletKey(party.ownerId,party.userIdentityId);
    let row=workspace.get(key);
    if (row) return row;
    assertReadableCustomWallet(party);
    const revision=kvGet(key);
    const state=revision ? migrateLegacyParsedState(JSON.parse(revision) as Record<string,unknown>,Boolean(party.ownerId)) : createDefaultWalletState();
    if (!revision && party.ownerId) { state.balance=0;state.transactions=[];state.primaryCurrency="KRW";state.displayCurrency="KRW";state.cards[0].bankLabel=DEFAULT_WALLET_BANKS.KRW; }
    row={party,state,revision,changed:false};workspace.set(key,row);return row;
  };
  const debitWallet=revisionOf(payer);
  const sourceAccount=debitWallet.state.customAccounts?.find(c=>c.id===money.accountId);
  const debit=sourceAccount?.entries.find(row=>row.id===input.debitId && row.chat?.messageId===input.messageId && row.chat.action==="send");
  if (isCanceledWalletReference(debitWallet.state,input.messageId) || !debit?.chat?.money || debit.chat.mediaType!==input.mediaType || debit.amountMinor!==-money.amountMinor || !sameChatCustomMoney(debit.chat.money,money))
    throw new Error("未找到这张款项卡片的有效扣款，未更改余额。");
  const awards=debit.chat.groupAwards || [];
  if (debit.chat.groupReturned) throw new Error("这笔款项已退回。");
  if (awards.some(a=>a.party===actor) && input.action==="claim") throw new Error("你已经领过这笔款项。");
  const available=money.amountMinor-awards.reduce((sum,a)=>sum+a.amountMinor,0);
  const left=(money.groupCount||1)-awards.length;
  if (available<=0 || left<1) throw new Error(packet ? "红包已领完" : "转账已收款");
  if (available<left) throw new Error("群红包的金额凭据不完整。");
  if(input.action==="refund") for(const participant of money.groupRecipients || [money.recipient!]) {
    const party=chatWalletPartyFromKey(participant);
    if(!party||(!party.ownerId&&!party.userIdentityId&&getActiveUserWalletIdentityId())) throw new Error("无法核验原收款身份，未退回款项。");
    const {state}=revisionOf(party);
    const prior=state.processedReferences?.[customReceiptKey("claim",input.messageId,input.debitId)]?.id ||
      state.customAccounts?.flatMap(a=>a.entries).find(e=>e.chat?.action==="claim"&&e.chat.messageId===input.messageId&&e.chat.debitId===input.debitId)?.id;
    if(prior&&!awards.some(a=>a.party===participant&&a.entryId===prior))throw new Error("已有未同步的款项领取凭据，未重复退回。");
  }
  const target=input.action==="claim"?revisionOf(input):debitWallet;
  const obsolete=walletObsoleteInput(target.state,{amount:1,currency:target.state.primaryCurrency,title:"群聊款项",relatedMessageId:input.messageId,createdAt:input.createdAt});
  if (obsolete) throw new Error(obsolete);
  if (target.state.processedReferences?.[customReceiptKey(input.action,input.messageId,input.debitId)] ||
      target.state.customAccounts?.some(a=>a.entries.some(e=>e.chat?.action===input.action&&e.chat.messageId===input.messageId&&e.chat.debitId===input.debitId)))
    throw new Error("已有这笔群款项的结算凭据，未重复入账。");
  // Same capped double-average rule as standard group packets, in integers.
  const max=Math.min(available-left+1,Math.max(1,Math.floor(available/left*2)));
  const amountMinor=input.action==="refund"||left===1?available:1+Math.min(max-1,Math.floor(Math.max(0,Math.min(.999999999,(input.random||Math.random)()))*max));
  if (!Number.isSafeInteger(amountMinor) || amountMinor<=0 || amountMinor>available) throw new Error("红包分配金额无效。");
  const entryId=generateWalletId("custom_chat");
  const nextAwards=input.action==="claim"?[...awards,{party:actor,amountMinor,entryId,name:input.actorName}]:awards;
  const debitRef=input.action==="claim"?{...debit.chat,groupAwards:nextAwards}:{...debit.chat,groupReturned:{amountMinor,entryId}};
  debitWallet.state={...debitWallet.state,customAccounts:debitWallet.state.customAccounts!.map(c=>c.id!==sourceAccount!.id?c:{
    ...c,entries:c.entries.map(e=>e.id===debit.id?{...e,chat:debitRef}:e),
  })};
  debitWallet.changed=true;
  const accounts=target.state.customAccounts || [];
  const matching=accounts.filter(c=>customNameKey(c.name)===customNameKey(money.name));
  const dest=input.action==="refund"?accounts.find(c=>c.id===money.accountId):matching[0];
  if (input.action==="claim" && (matching.length>1 || (dest&&!sameChatCustomDenomination(dest,money))))
    throw new Error("同名自定义币种的单位或小数位不同，不能入账。");
  const balanceMinor=(dest?.balanceMinor||0)+amountMinor;
  if (!Number.isSafeInteger(balanceMinor)) throw new Error("超过此账户的余额范围。");
  const actionName=input.action==="claim"?(packet?"领取红包":"收到转账"):(money.groupRecipients?"收回群红包余额":packet?"红包退回":"转账退回");
  const entry:WalletCustomEntry={id:entryId,amountMinor,createdAt:new Date().toISOString(),note:`${actionName}（${formatWalletCustomAmount(money,amountMinor)}）`,
    chat:{messageId:input.messageId,action:input.action,debitId:input.debitId,claimant:actor,money,mediaType:packet?"red_packet":"transfer",
      payerName:debit.chat.payerName,recipientName:input.action==="claim"?input.actorName:debit.chat.recipientName,note:debit.chat.note}};
  target.state={...target.state,customAccounts:dest ? accounts.map(c=>c.id===dest.id?{...c,balanceMinor,entries:[entry,...c.entries]}:c)
    : [...accounts,{id:generateWalletId("custom"),name:money.name,unit:money.unit,side:money.side,digits:money.digits,rate:null,cardFinish:"black",balanceMinor,entries:[entry]}]};
  target.changed=true;
  const changed=[...workspace.entries()].filter(([,row])=>row.changed);
  return {amountMinor,entryId,awards:nextAwards,edits:changed.map(([key,row])=>({key,expected:row.revision,
    value:serializeWalletRevision(normalizeWalletState({...row.state,updatedAt:new Date().toISOString()},Boolean(row.party.ownerId)),row.revision)})),
    notify:()=>{for(const [,row] of changed)notifyCustomWallet(row.party);}};
}

function saveWalletCustomEdit(current:WalletState, next:WalletState,ownerId?:string,userIdentityId?:string):WalletPaymentResult {
  try{return {ok:true,state:persistWallet(next,ownerId,userIdentityId,false,true)};}
  catch(e){return {ok:false,state:current,error:e instanceof Error?e.message:"余额未修改，请重试。"};}
}
/** Explicit changes to a single owner's fictional ledger. No conversion to a fiat payment account. */
export function saveWalletCustomCurrency(draft:WalletCustomDraft, ownerId?:string, userIdentityId?:string, existingId?:string):WalletPaymentResult {
  const state=loadWalletState(ownerId,userIdentityId), accounts=state.customAccounts ?? [];
  const currency=normalizeWalletCustomDraft(draft);
  if(!currency)return {ok:false,state,error:"请检查名称、单位、小数位和参考汇率。"};
  const old=existingId?accounts.find(c=>c.id===existingId):undefined;
  if(existingId&&!old)return {ok:false,state,error:"找不到当前账户。"};
  const name=customNameKey(currency.name);
  if(isReservedWalletCurrencyName(name)||WALLET_CURRENCIES.some(n=>customNameKey(n)===name)||accounts.some(c=>c.id!==existingId&&customNameKey(c.name)===name))return {ok:false,state,error:"同名货币已存在。"};
  if(old?.entries.length && (old.digits!==currency.digits || old.name!==currency.name || old.unit!==currency.unit))return {ok:false,state,error:"已有流水的币种不能修改名称、单位或小数位。"};
  const item={...currency,id:old?.id ?? generateWalletId("custom"),entries:old?.entries ?? [],balanceMinor:old?.balanceMinor ?? 0,generationInitialized:old?.generationInitialized};
  return saveWalletCustomEdit(state,{...state,customAccounts:old?accounts.map(c=>c.id===old.id?item:c):[...accounts,item]},ownerId,userIdentityId);
}
export function recordWalletCustomEntry(id:string,signedAmount:string,note:string,ownerId?:string,userIdentityId?:string):WalletPaymentResult {
  const state=loadWalletState(ownerId,userIdentityId), accounts=state.customAccounts ?? [];
  const c=accounts.find(a=>a.id===id), amountMinor=c && parseWalletCustomMinor(signedAmount,c.digits);
  if(!c || !amountMinor)return {ok:false,state,error:"请输入符合此币种小数位的非零金额。"};
  const balanceMinor=c.balanceMinor+amountMinor;
  if(balanceMinor<0 || !Number.isSafeInteger(balanceMinor))return {ok:false,state,error:"金额超出账户范围。"};
  const entry={id:generateWalletId("entry"),amountMinor,note:note.trim().slice(0,180),createdAt:new Date().toISOString()};
  const next=accounts.map(a=>a.id===c.id?{...a,balanceMinor,entries:[entry,...a.entries]}:a);
  return saveWalletCustomEdit(state,{...state,customAccounts:next},ownerId,userIdentityId);
}

/** One owner-scoped choice. A standard denomination also clears the custom
 * preference, without deleting its independent funds or changing past receipts. */
export function setWalletDefaultSettlementCurrency(choice:{standardCurrency:WalletCurrency}|{customId:string},ownerId?:string,userIdentityId?:string):WalletPaymentResult{
  const state=loadWalletState(ownerId,userIdentityId);
  if("customId" in choice){
    if(!state.customAccounts?.some(c=>c.id===choice.customId))return {ok:false,state,error:"未找到这个账户的币种。"};
    return saveWalletCustomEdit(state,{...state,preferredCustomAccountId:choice.customId},ownerId,userIdentityId);
  }
  const currency=choice.standardCurrency;
  if(!WALLET_CURRENCIES.includes(currency))return {ok:false,state,error:"不支持的结算币种。"};
  return saveWalletCustomEdit(state,{...state,preferredCustomAccountId:undefined,primaryCurrency:currency,
    commonCurrencies:state.commonCurrencies?.filter(c=>c!==currency),
    cards:state.cards.map(c=>({...c,bankLabel:walletBankForCurrencyChange(c.bankLabel,state.primaryCurrency,currency)}))
  },ownerId,userIdentityId);
}
export function setWalletCustomPreference(id:string|null,ownerId?:string,userIdentityId?:string):WalletPaymentResult{
  const state=loadWalletState(ownerId,userIdentityId);
  return setWalletDefaultSettlementCurrency(id!==null?{customId:id}:{standardCurrency:state.primaryCurrency},ownerId,userIdentityId);
}
