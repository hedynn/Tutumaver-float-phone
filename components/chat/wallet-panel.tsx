"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ChevronLeft, ChevronRight, Plus, RefreshCw, Settings2 } from "lucide-react";
import { CHARACTERS_UPDATED_EVENT, loadCharacters } from "@/lib/character-storage";
import {WalletFixedRuleEditor} from "./wallet-fixed-rule-editor";
import {WalletResetControl} from "./wallet-reset-control";
import {settleWalletFixedRules} from "@/lib/wallet-life-generation";
import { WalletRoleSetup } from "./wallet-role-setup";
import { withdrawYtbIncome } from "@/lib/ytb-runtime";
import { refreshWalletLiving, suggestWalletBase } from "@/lib/wallet-life-generation";
import { WALLET_CURRENCIES, WALLET_UPDATED_EVENT, formatCurrencyAmount, getWalletAssetEstimate, getWalletAccountBalance, getWalletCurrencyBalance, getWalletVisibleCurrencies, convertWalletCurrency, exchangeWalletAmount, loadWalletState, recordWalletManual, repayWalletCredit, saveWalletState, setWalletCurrencyBalance } from "@/lib/wallet-storage";
import { walletBankCardNames, walletBankForCurrencyChange } from "@/lib/wallet-bank-labels";
import { WalletBankCard } from "./wallet-bank-card";
import { WalletTransactionReceipt } from "./wallet-transaction-receipt";
import cardStyles from "./wallet-bank-card.module.css";
import styles from "./wallet-ledger.module.css";
import type { WalletCurrency, WalletState, WalletTransaction } from "@/lib/wallet-types";

type Props = { onBack: () => void; ownerId?: string; ownerName?: string; cardholderName?: string; readOnly?: boolean; onRefresh?: () => Promise<void> | void; refreshLoading?: boolean };
const scaled = (size: number) => `calc(${size}px * var(--app-text-scale, 1))`;
const names: Record<WalletCurrency, string> = { CNY: "人民币", KRW: "韩元", JPY: "日元", USD: "美元", EUR: "欧元", HKD: "港币", TWD: "新台币", AUD: "澳元" };
const symbols: Record<WalletCurrency, string> = { CNY: "¥", KRW: "₩", JPY: "¥", USD: "$", EUR: "€", HKD: "HK$", TWD: "NT$", AUD: "A$" };
const circle: React.CSSProperties = { height: 38, width: 38, borderRadius: 20, border: "1px solid var(--wallet-border, #ededed)", background: "var(--wallet-surface, white)", display: "grid", placeItems: "center" };
const button: React.CSSProperties = { background: "var(--wallet-action, #111)", color: "var(--wallet-action-ink, #fff)", border: 0, borderRadius: 14, padding: "12px 16px", fontWeight: 700, fontSize: scaled(11.5) };
const field: React.CSSProperties = { display: "grid", gap: 6, marginBottom: 13, fontSize: scaled(11.5), color: "var(--wallet-secondary, #555)" };
const inputClass = "ui-input";
const billFilters = { all: "全部", expense: "支出", income: "收入" } as const;
type BillFilter = keyof typeof billFilters;

function groupBills(transactions: WalletTransaction[]) {
  const groups = new Map<string, { date: Date; entries: WalletTransaction[] }>();
  for (const transaction of transactions) {
    const date = new Date(transaction.createdAt);
    const key = date.toDateString();
    const group = groups.get(key);
    if (group) group.entries.push(transaction);
    else groups.set(key, { date, entries: [transaction] });
  }
  return groups;
}
const newCreditNumber = () => `**** **** **** ${String(Math.floor(Math.random() * 10000)).padStart(4, "0")}`;

export function WalletPanel({ onBack, ownerId, ownerName, cardholderName, readOnly = false, onRefresh, refreshLoading = false }: Props) {
  const [wallet, setWallet] = useState<WalletState>(() => loadWalletState(ownerId));
  const cardStripRef = useRef<HTMLDivElement>(null);
  const mainScrollRef = useRef<HTMLElement>(null);
  const pendingFilterScrollTop = useRef<number | null>(null);
  const [filter, setFilter] = useState<BillFilter>("all");
  const [showAll, setShowAll] = useState(false);
  const [activeCard, setActiveCard] = useState("debit");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [characters, setCharacters] = useState(() => loadCharacters());
  const [entryOpen, setEntryOpen] = useState(false);
  const [selected, setSelected] = useState<WalletTransaction | null>(null);
  const [direction, setDirection] = useState<"in" | "out">("in");
  const [creditAction, setCreditAction] = useState<"repay" | "spend">("repay");
  const [entryTitle, setEntryTitle] = useState("");
  const [entryAmount, setEntryAmount] = useState("");
  const [entryCurrency, setEntryCurrency] = useState<WalletCurrency>("CNY");
  const [editCurrency, setEditCurrency] = useState<WalletCurrency | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [currencyAction,setCurrencyAction]=useState<WalletCurrency|null>(null);
  const [fxFrom,setFxFrom]=useState<WalletCurrency|null>(null);
  const [fxTo,setFxTo]=useState<WalletCurrency|null>(null);
  const [fxAmount,setFxAmount]=useState("");
  const [fxBusy,setFxBusy]=useState(false);
  const fxSubmitLock=useRef(false);
  const fxRequestId=useRef("");
  const [busy, setBusy] = useState(false);
  const [suggestion, setSuggestion] = useState<{currency: WalletCurrency; amount: number; explanation: string} | null>(null);
  const [error, setError] = useState("");
  const cardCount = wallet.cards.length + Number(Boolean(wallet.creditEnabled));
  useEffect(() => {
    const strip = cardStripRef.current;
    if (!strip || cardCount < 2) return;

    let frame: number | undefined;
    const onScroll = () => {
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        const center = strip.scrollLeft + strip.clientWidth / 2;
        let nearest: HTMLElement | undefined;
        let distance = Infinity;
        for (const card of Array.from(strip.children) as HTMLElement[]) {
          const gap = Math.abs(card.offsetLeft + card.offsetWidth / 2 - center);
          if (gap < distance) {
            nearest = card;
            distance = gap;
          }
        }
        if (nearest?.dataset.accountId) setActiveCard(nearest.dataset.accountId);
      });
    };

    strip.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      strip.removeEventListener("scroll", onScroll);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [cardCount]);

  function changeBillFilter(next: BillFilter) {
    const scroller = mainScrollRef.current;
    pendingFilterScrollTop.current = scroller ? scroller.scrollTop : null;
    setFilter(next);
    setShowAll(false);
  }
  useLayoutEffect(() => {
    const top = pendingFilterScrollTop.current;
    if (top === null) return;
    const scroller = mainScrollRef.current;
    if (scroller) scroller.scrollTop = top;
    pendingFilterScrollTop.current = null;
  }, [filter]);
  useEffect(() => {
    setWallet(settleWalletFixedRules(ownerId)); setActiveCard("debit");
    const sync = () => setWallet(loadWalletState(ownerId));
    window.addEventListener(WALLET_UPDATED_EVENT, sync);
    if (!ownerId) {
      window.addEventListener("settings-bindings-updated", sync);
      window.addEventListener("user-identities-updated", sync);
    }
    return () => {
      window.removeEventListener(WALLET_UPDATED_EVENT, sync);
      window.removeEventListener("settings-bindings-updated", sync);
      window.removeEventListener("user-identities-updated", sync);
    };
  }, [ownerId]);
  useEffect(() => {
    const sync = () => setCharacters(loadCharacters());
    sync();
    window.addEventListener(CHARACTERS_UPDATED_EVENT, sync);
    return () => window.removeEventListener(CHARACTERS_UPDATED_EVENT, sync);
  }, []);
  const isCredit = activeCard === "credit" && wallet.creditEnabled;
  const card = wallet.cards.find(item => item.id === activeCard) ?? wallet.cards[0];
  const roleCardIds = useMemo(() => new Set(wallet.cards.map(item => item.id)), [wallet.cards]);
  const visible = card?.id !== wallet.defaultCardId && card?.currency && !isCredit ? [card.currency] : getWalletVisibleCurrencies(wallet);
  const all = useMemo(() => wallet.transactions.filter(tx => {
    if (ownerId) {
      const accountId = tx.credit || tx.cardId === "wallet_credit_card" ? "credit" : roleCardIds.has(tx.cardId) ? tx.cardId : wallet.defaultCardId;
      if (accountId !== (isCredit ? "credit" : card?.id)) return false;
    }
    if (filter === "all") return true;
    if (tx.kind === "currency_exchange") return false;
    const income = tx.credit ? tx.amount < 0 : tx.amount >= 0;
    return filter === "income" ? income : !income;
  }), [wallet.transactions, wallet.defaultCardId, ownerId, card?.id, isCredit, roleCardIds, filter]);
  useEffect(() => setShowAll(false), [activeCard]);
  const groups = groupBills(all.slice(0, showAll ? undefined : 10));
  const canOpenCurrency = !isCredit && card?.id === wallet.defaultCardId;
  const availableToExchange = (currency: WalletCurrency) => getWalletAccountBalance(wallet, wallet.defaultCardId, currency);
  function update(partial: Partial<WalletState>) { setWallet(saveWalletState({ ...wallet, ...partial }, ownerId)); }
  async function suggestBase() { setBusy(true); setError(""); try { setSuggestion(await suggestWalletBase(ownerId)); } catch (cause) { setError(cause instanceof Error ? cause.message : "建议失败"); } finally { setBusy(false); } }
  function acceptBase() { if (!suggestion) return; const result = setWalletCurrencyBalance(suggestion.currency, suggestion.amount, ownerId); if (!result.ok) { setError(result.error || "设置失败"); return; } setWallet(result.state); setSuggestion(null); setError(""); }
  function toggleCommon(currency: WalletCurrency) { update({ commonCurrencies: wallet.commonCurrencies?.includes(currency) ? wallet.commonCurrencies.filter(item => item !== currency) : [...(wallet.commonCurrencies || []), currency] }); }
  async function refresh() {
    if (busy || refreshLoading) return;
    setBusy(true); setError("");
    try {
      withdrawYtbIncome(ownerId);
      if (onRefresh) await onRefresh(); else { const result = await refreshWalletLiving(ownerId); if (result.skipped) setError(`${result.skipped} 条超过可用余额，未记入流水。`); }
      setWallet(loadWalletState(ownerId)); setShowAll(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "刷新失败，请重试。"); }
    finally { setBusy(false); }
  }
  function saveEntry() {
    const amount = Number(entryAmount);
    const result = recordWalletManual({ ownerId, direction, currency: entryCurrency, amount, title: entryTitle.trim() || (direction === "in" ? "手动入账" : "手动支出"), detail: entryTitle.trim(), category: "手动记账" });
    if (!result.ok) { setError(result.error || "记账失败"); return; }
    setWallet(result.state); setEntryOpen(false); setEntryAmount(""); setEntryTitle(""); setError("");
  }
  function beginExchange(from:WalletCurrency){fxRequestId.current=`manual_fx_${Date.now()}_${Math.random().toString(36).slice(2)}`;setFxFrom(from);setFxTo((wallet.commonCurrencies||[]).find(c=>c!==from)|| (wallet.primaryCurrency!==from?wallet.primaryCurrency:null));setFxAmount("");setCurrencyAction(null);setError("");}
  function submitExchange(){if(!fxFrom||!fxTo||fxBusy||fxSubmitLock.current)return;fxSubmitLock.current=true;setFxBusy(true);try{const result=convertWalletCurrency({ownerId,from:fxFrom,to:fxTo,amount:Number(fxAmount),requestId:fxRequestId.current});if(!result.ok){setError(result.error||"兑换失败");return;}setWallet(result.state);setFxFrom(null);setFxAmount("");setError("");}finally{fxSubmitLock.current=false;setFxBusy(false);}}
  function saveBase() {
    if (!editCurrency) return;
    const result = setWalletCurrencyBalance(editCurrency, Number(editAmount), ownerId);
    if (!result.ok) { setError(result.error || "调整失败"); return; }
    setWallet(result.state); setEditCurrency(null); setError("");
  }
  function creditSubmit() {
    if (creditAction === "spend") {
      const result = recordWalletManual({ ownerId, direction: "out", currency: entryCurrency, amount: Number(entryAmount), title: entryTitle.trim() || "信用卡消费", detail: entryTitle.trim(), category: "信用卡消费", credit: true });
      if (!result.ok) { setError(result.error || "记账失败"); return; }
      setWallet(result.state); setEntryAmount(""); setEntryTitle(""); setEntryOpen(false); setError(""); return;
    }
    repay();
  }
  function repay() {
    const result = repayWalletCredit(ownerId, entryCurrency, Number(entryAmount));
    if (!result.ok) { setError(result.error || "还款失败"); return; }
    setWallet(result.state); setEntryAmount(""); setEntryOpen(false); setError("");
  }
  return <div className="wallet-page-root" style={{ background: "var(--wallet-page, #fbfaf9)", color: "var(--wallet-text, #151515)", height: "100%", minHeight: 0, position: "relative", display: "flex", flexDirection: "column", fontFamily: "var(--app-font-family, system-ui)", fontSize: scaled(12) }}>
    <style>{`.wallet-page-root .ui-input { font-size: calc(12px * var(--app-text-scale, 1)); padding: 8px 11px; border-radius: 12px; } .wallet-page-root button { font-family: inherit; }`}</style>
    <header className="wallet-page-header">
      <button type="button" onClick={onBack} aria-label="返回"><ChevronLeft size={19}/></button>
      <div style={{ display: "flex", gap: 9 }}>
        {onRefresh && <button type="button" onClick={refresh} disabled={busy || refreshLoading} aria-label="刷新角色流水"><RefreshCw size={18} className={busy || refreshLoading ? "cp-spin" : ""}/></button>}
        {!readOnly && <button type="button" onClick={() => setSettingsOpen(true)} aria-label="钱包设置"><Settings2 size={18}/></button>}
      </div>
    </header>
    <main ref={mainScrollRef} style={{ overflowY: "auto", overflowAnchor: "none", overscrollBehaviorY: "contain", minHeight: 0, flex: 1, padding: "var(--phone-compact-appbar-content-gap) 22px calc(env(safe-area-inset-bottom, 0px) + 34px)" }}>
      <div style={{ marginBottom: 28 }}><span style={{ display: "block", color: "var(--wallet-muted, #999)", letterSpacing: 3, fontSize: scaled(10), fontWeight: 700 }}>PAY · WALLET</span><h1 style={{ fontSize: scaled(22), margin: "8px 0 5px" }}>{ownerName || "我的"}资产</h1><div style={{ color: "var(--wallet-secondary, #777)", fontSize: scaled(11) }}>总资产 · {wallet.displayCurrency} · 参考汇率</div><strong style={{ display: "block", fontSize: scaled(34), letterSpacing: -1, lineHeight: 1.25, marginTop: 4 }}>{formatCurrencyAmount(getWalletAssetEstimate(wallet), wallet.displayCurrency)}</strong></div>
      <section><div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 13 }}><h2 style={{ fontSize: scaled(18), margin: 0 }}>我的卡片</h2>{!wallet.creditEnabled && !readOnly && <button onClick={() => { update({ creditEnabled: true, creditMaskedNumber: wallet.creditMaskedNumber || newCreditNumber() }); setActiveCard("credit"); requestAnimationFrame(() => cardStripRef.current?.scrollTo({ left: cardStripRef.current.scrollWidth, behavior: "smooth" })); }} type="button" aria-label="开通信用卡" style={{ ...circle, height: 32, width: 32 }}><Plus size={18}/></button>}</div>
        <div ref={cardStripRef} className={cardStyles.strip} data-carousel={cardCount > 1} aria-label="银行卡">
          {wallet.cards.map(item => {
            const id = item.id === wallet.defaultCardId ? "debit" : item.id;
            const currency = item.currency ?? wallet.primaryCurrency;
            const bank = walletBankCardNames(item.bankLabel, currency);
            return <WalletBankCard
              key={item.id} id={id} active={activeCard === id} kind="debit" accountKind={item.accountKind}
              bank={bank.title} localBank={bank.subtitle} holder={cardholderName ?? ownerName}
              account={item.title} number={item.maskedNumber} currency={currency}
            />;
          })}
          {wallet.creditEnabled && (() => {
            const bank = walletBankCardNames(wallet.cards[0]?.bankLabel, wallet.primaryCurrency);
            return <WalletBankCard
              id="credit" active={activeCard === "credit"} kind="credit" bank={bank.title} localBank={bank.subtitle}
              holder={cardholderName ?? ownerName} number={wallet.creditMaskedNumber ?? ""} currency={wallet.primaryCurrency}
            />;
          })()}
        </div>
        {cardCount > 1 && <div style={{ textAlign: "center", marginTop: 9, color: "var(--wallet-muted, #999)", fontSize: scaled(11) }}>● {isCredit ? "信用卡" : card?.title} · 左右滑动切卡</div>}
      </section>
      <section style={{ marginTop: 30 }}><div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}><h2 style={{ margin: 0, fontSize: scaled(18) }}>{isCredit ? "各币种欠款" : "币种余额"}</h2>{isCredit && !readOnly && <div style={{ display: "flex", gap: 6 }}><button type="button" onClick={() => { setCreditAction("spend"); setEntryCurrency(wallet.primaryCurrency); setEntryOpen(true); setError(""); }} style={{ ...button, padding: "8px 10px", fontSize: scaled(11), background: "#eee", color: "var(--wallet-text, #222)" }}>记支出</button><button type="button" onClick={() => { setCreditAction("repay"); setEntryCurrency(wallet.primaryCurrency); setEntryOpen(true); setError(""); }} style={{ ...button, padding: "8px 14px", fontSize: scaled(11) }}>还款</button></div>}</div>
        <div className={styles.currencies}>
          {visible.map(currency => {
            const value = isCredit ? wallet.creditDebts?.[currency] || 0
              : getWalletAccountBalance(wallet, card?.id ?? wallet.defaultCardId, currency);
            const info = <>
              <span className={styles.currencyCode}>{currency}</span>
              {names[currency] && <span className={styles.currencyName}>{names[currency]}</span>}
              <strong>{formatCurrencyAmount(value, currency)}</strong>
            </>;
            return canOpenCurrency ? (
              <button type="button" className={styles.currency} key={currency} onClick={() => { setCurrencyAction(currency); setError(""); }}>
                {info}<ChevronRight className={styles.currencyArrow} size={14} aria-hidden="true" />
              </button>
            ) : <div className={styles.currency} key={currency}>{info}</div>;
          })}
        </div>
        {!readOnly && !isCredit && <div style={{ display: "flex", gap: 10, marginTop: 14 }}>{(["in","out"] as const).map(value => <button key={value} type="button" onClick={() => { setDirection(value); setEntryCurrency(wallet.primaryCurrency); setEntryOpen(true); setError(""); }} style={{ ...button, flex: 1, background: "var(--wallet-surface, white)", color: "var(--wallet-action, #111)", border: "1px solid var(--wallet-border, #eee)" }}>银行卡{value === "in" ? "入账" : "支出"}</button>)}</div>}
      </section>
      <section className={styles.ledger}>
        <div className={styles.ledgerHeader}>
          <h2>最近账单</h2>
          <div className={styles.ledgerActions}>
            <div className={styles.billFilters} aria-label="账单筛选">
              {(Object.keys(billFilters) as BillFilter[]).map(value => (
                <button type="button" key={value} aria-pressed={filter === value} onClick={() => changeBillFilter(value)}>
                  {billFilters[value]}
                </button>
              ))}
            </div>
            {!ownerId && (
              <button className={styles.billRefresh} type="button" disabled={busy} aria-label="刷新我的生活流水" onClick={refresh}>
                <RefreshCw size={15} className={busy ? "cp-spin" : ""} />
              </button>
            )}
          </div>
        </div>
        {groups.size ? [...groups].map(([key, { date, entries }]) => (
          <div key={key} className={styles.billGroup}>
            <h3>{Number.isNaN(date.getTime()) ? "日期未知" : date.toLocaleDateString("zh-CN", {
              year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
              month: "long",
              day: "numeric",
            })}</h3>
            {entries.map(tx => {
              const income = tx.credit ? tx.amount < 0 : tx.amount >= 0;
              const exchange = tx.kind === "currency_exchange";
              const Icon = exchange ? ArrowLeftRight : income ? ArrowDownLeft : ArrowUpRight;
              const value = formatCurrencyAmount(Math.abs(tx.amount), tx.currency || "CNY");
              const sign = tx.amount === 0 ? "" : tx.amount > 0 ? "+" : "−";
              const time = new Date(tx.createdAt);
              const hour = Number.isNaN(time.getTime()) ? "" : time.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
              return (
                <button type="button" className={styles.billRow} key={tx.id} onClick={() => setSelected(tx)}>
                  <span className={styles.billIcon}><Icon size={15} strokeWidth={1.8} aria-hidden="true" /></span>
                  <span className={styles.billInfo}>
                    <strong>{tx.title}</strong>
                    <small>{[hour, tx.category].filter(Boolean).join(" · ")}</small>
                  </span>
                  <strong className={styles.billAmount} data-tone={exchange ? "exchange" : income ? "income" : "expense"}>
                    {exchange ? `${value} → ${formatCurrencyAmount(tx.exchangeToAmount ?? 0, tx.exchangeToCurrency || wallet.primaryCurrency)}` : `${sign}${value}`}
                  </strong>
                </button>
              );
            })}
          </div>
        )) : <div className={styles.empty}>暂无流水</div>}
        {all.length > 10 && (
          <button type="button" className={styles.more} onClick={() => setShowAll(!showAll)}>
            {showAll ? "收起" : `查看更多（剩余 ${all.length - 10} 条）`}
          </button>
        )}
      </section>{error && <p role="status" style={{ color: "var(--wallet-expense, #b34a35)", fontSize: 12 }}>{error}</p>}
    </main>
    {settingsOpen && <div onClick={() => setSettingsOpen(false)} style={{ position: "absolute", inset: 0, zIndex: 50, background: "#0008", display: "flex", alignItems: "flex-end" }}><div onClick={event => event.stopPropagation()} data-keyboard-bar data-keyboard-sheet role="dialog" aria-label="钱包设置" style={{ background: "var(--wallet-surface, #fff)", borderRadius: "26px 26px 0 0", padding: 23, width: "100%", maxHeight: "80%", overflowY: "auto" }}><h2 style={{ fontSize: scaled(17), margin: "0 0 17px" }}>钱包设置</h2><label style={field}>设置账户<select className={inputClass} value={selectedRoleId} onChange={event => setSelectedRoleId(event.target.value)}><option value="">我自己的账户</option>{characters.map(character => <option key={character.id} value={character.id}>{character.name}</option>)}</select></label>{selectedRoleId ? <WalletRoleSetup key={selectedRoleId} ownerId={selectedRoleId} ownerName={characters.find(character => character.id === selectedRoleId)?.name || "角色"}/> : <><label style={field}>默认结算币种<select className={inputClass} value={wallet.primaryCurrency} onChange={e => update({ primaryCurrency: e.target.value as WalletCurrency, commonCurrencies: wallet.commonCurrencies?.filter(c => c !== e.target.value), cards: wallet.cards.map(card => ({ ...card, bankLabel: walletBankForCurrencyChange(card.bankLabel, wallet.primaryCurrency, e.target.value as WalletCurrency) })) })}>{WALLET_CURRENCIES.map(c => <option key={c} value={c}>{names[c]} · {c}</option>)}</select></label><label style={field}>总资产显示币种<select className={inputClass} value={wallet.displayCurrency} onChange={e => update({ displayCurrency: e.target.value as WalletCurrency })}>{WALLET_CURRENCIES.map(c => <option key={c} value={c}>{names[c]} · {c}</option>)}</select></label><div style={{ ...field }}>其他常用币种<div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>{WALLET_CURRENCIES.filter(c => c !== wallet.primaryCurrency).map(c => <button type="button" key={c} onClick={() => toggleCommon(c)} style={{ border: "1px solid var(--wallet-border, #ddd)", background: wallet.commonCurrencies?.includes(c) ? "#111" : "#fff", color: wallet.commonCurrencies?.includes(c) ? "#fff" : "#444", borderRadius: 18, padding: "7px 11px" }}>{c}</button>)}</div></div><label style={{ ...field, display: "flex", justifyContent: "space-between" }}>收到外币自动换成默认币种<input type="checkbox" checked={wallet.autoConvertReceived} onChange={e => update({ autoConvertReceived: e.target.checked })}/></label><label style={field}>经济情况（可模糊填写）<input className={inputClass} value={wallet.wealthLevel || ""} onChange={e => update({ wealthLevel: e.target.value })} placeholder="例如：收入稳定，花钱谨慎"/></label><label style={field}>收入来源（可模糊填写）<input className={inputClass} value={wallet.incomeSources || ""} onChange={e => update({ incomeSources: e.target.value })} placeholder="例如：自由职业和家里偶尔补贴"/></label><WalletFixedRuleEditor wallet={wallet} onChange={rules=>{const current=loadWalletState(ownerId);const debts={...current.fixedDebtBalances};for(const r of rules){const old=current.fixedRules?.find(v=>v.id===r.id);if(r.kind==="debt"&&r.debtTarget==="loan"&&(!old||old.principal!==r.principal))debts[r.id]=r.principal||0;}setWallet(saveWalletState({...current,fixedRules:rules,fixedDebtBalances:debts},ownerId));}}/>{<label style={{ ...field, display: "flex", justifyContent: "space-between" }}>开通信用卡<input type="checkbox" checked={wallet.creditEnabled} onChange={e => { if (Object.values(wallet.creditDebts || {}).every(value => !value)) { update({ creditEnabled: e.target.checked, creditMaskedNumber: wallet.creditMaskedNumber || newCreditNumber() }); setActiveCard("debit"); } else setError("请先还清信用卡欠款。"); }}/></label>}<div style={{ marginBottom: 18 }}><button type="button" onClick={suggestBase} disabled={busy} style={{ ...button, background: "var(--wallet-soft, #f5f5f5)", color: "var(--wallet-text, #333)", width: "100%" }}>{busy ? "正在参考人设…" : "AI 建议基础金额"}</button>{suggestion && <div style={{ padding: 12, marginTop: 8, background: "var(--wallet-soft, #fafafa)", borderRadius: 12, fontSize: scaled(11.5) }}>建议 {formatCurrencyAmount(suggestion.amount, suggestion.currency)}<p>{suggestion.explanation}</p><button type="button" onClick={acceptBase} style={button}>确认采用</button></div>}</div>{ownerId && <div style={{ marginBottom: 18 }}><b>角色储蓄卡基础金额</b><div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginTop: 8 }}>{WALLET_CURRENCIES.map(c => <button key={c} type="button" onClick={() => { setEditCurrency(c); setEditAmount(String(getWalletCurrencyBalance(wallet,c))); setSettingsOpen(false); }} style={{ ...button, background: "var(--wallet-soft, #f5f5f5)", color: "var(--wallet-text, #333)", padding: "7px 10px" }}>{c}</button>)}</div></div>}{ownerId && <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}><button type="button" style={{ ...button, flex: 1, background: "var(--wallet-soft, #f5f5f5)", color: "var(--wallet-text, #333)" }} onClick={() => { setActiveCard("debit"); setDirection("in"); setEntryCurrency(wallet.primaryCurrency); setEntryOpen(true); setSettingsOpen(false); }}>角色入账</button><button type="button" style={{ ...button, flex: 1, background: "var(--wallet-soft, #f5f5f5)", color: "var(--wallet-text, #333)" }} onClick={() => { setActiveCard("debit"); setDirection("out"); setEntryCurrency(wallet.primaryCurrency); setEntryOpen(true); setSettingsOpen(false); }}>角色支出</button>{wallet.creditEnabled && <button type="button" style={{ ...button, flex: 1, background: "var(--wallet-soft, #f5f5f5)", color: "var(--wallet-text, #333)" }} onClick={() => { setActiveCard("credit"); setCreditAction("spend"); setEntryCurrency(wallet.primaryCurrency); setEntryOpen(true); setSettingsOpen(false); }}>角色刷卡</button>}{wallet.creditEnabled && <button type="button" style={{ ...button, flex: 1, background: "var(--wallet-soft, #f5f5f5)", color: "var(--wallet-text, #333)" }} onClick={() => { setActiveCard("credit"); setCreditAction("repay"); setEntryCurrency(wallet.primaryCurrency); setEntryOpen(true); setSettingsOpen(false); }}>角色还款</button>}</div>}<p style={{ color: "var(--wallet-muted, #999)", fontSize: 11 }}>参考汇率为固定估算值，非实时市场报价。外币原价会记录在账单里。仅在有现实依据时生成收入和生活消费。</p></>}<button type="button" style={{ ...button, width: "100%", marginTop: 15 }} onClick={() => setSettingsOpen(false)}>完成</button>{!readOnly&&<WalletResetControl key={`wallet-reset:${selectedRoleId||"self"}`} ownerId={selectedRoleId||undefined} name={selectedRoleId?characters.find(c=>c.id===selectedRoleId)?.name||"角色":"当前用户"} onReset={()=>{setWallet(loadWalletState(ownerId));setSuggestion(null);setError("");}}/>}</div></div>}
    {entryOpen && <div onClick={() => setEntryOpen(false)} style={{ position: "absolute", inset: 0, zIndex: 51, background: "#0008", display: "flex", alignItems: "flex-end" }}><div onClick={e => e.stopPropagation()} data-keyboard-bar data-keyboard-sheet role="dialog" aria-label={creditAction === "repay" && activeCard === "credit" ? "信用卡还款" : isCredit ? "信用卡支出" : "手动记账"} style={{ background: "var(--wallet-surface, #fff)", padding: 23, borderRadius: "25px 25px 0 0", width: "100%" }}><h2>{isCredit ? creditAction === "repay" ? "从储蓄卡还款" : "信用卡支出" : direction === "in" ? "银行卡入账" : "银行卡支出"}</h2>{(!isCredit || creditAction === "spend") && <label style={field}>来源或用途<input className={inputClass} value={entryTitle} onChange={e => setEntryTitle(e.target.value)} placeholder="例如：工资、CU 午餐"/></label>}<div style={{ display: "flex", gap: 10 }}><label style={{ ...field, flex: 1 }}>金额<input className={inputClass} type="number" min="0.01" value={entryAmount} onChange={e => setEntryAmount(e.target.value)}/></label><label style={{ ...field, width: 106 }}>币种<select className={inputClass} value={entryCurrency} onChange={e => setEntryCurrency(e.target.value as WalletCurrency)}>{WALLET_CURRENCIES.map(c => <option key={c} value={c}>{symbols[c]} {c}</option>)}</select></label></div>{isCredit && creditAction === "repay" && <p style={{ fontSize: 12, color: "var(--wallet-secondary, #777)" }}>该币种欠款 {formatCurrencyAmount(wallet.creditDebts?.[entryCurrency] || 0, entryCurrency)}</p>}{error && <p style={{ color: "var(--wallet-expense, #b33)" }}>{error}</p>}<button type="button" onClick={isCredit ? creditSubmit : saveEntry} style={{ ...button, width: "100%" }}>确认</button></div></div>}
    {currencyAction && (
      <div className={styles.currencyScrim} onClick={() => setCurrencyAction(null)}>
        <div className={styles.currencySheet} onClick={event => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="币种余额操作">
          <div className={styles.sheetHeading}>
            <h2>{names[currencyAction] || currencyAction}</h2>
            <span className={styles.currencyCode}>{currencyAction}</span>
          </div>
          <div className={styles.sheetBalance}>
            <span>当前余额</span>
            <strong>{formatCurrencyAmount(availableToExchange(currencyAction), currencyAction)}</strong>
          </div>
          <div className={styles.sheetActions}>
            <button type="button" style={button} onClick={() => beginExchange(currencyAction)}>兑换成外币</button>
            {!readOnly && <button type="button" className={styles.secondaryAction} onClick={() => {
              setEditCurrency(currencyAction);
              setEditAmount(String(getWalletCurrencyBalance(wallet, currencyAction)));
              setCurrencyAction(null);
            }}>调整基础余额</button>}
          </div>
          <button type="button" className={styles.sheetCancel} onClick={() => setCurrencyAction(null)}>取消</button>
        </div>
      </div>
    )}
    {fxFrom && <div onClick={()=>!fxBusy&&setFxFrom(null)} style={{position:"absolute",inset:0,zIndex:53,background:"#0008",display:"flex",alignItems:"flex-end"}}><div onClick={e=>e.stopPropagation()} data-keyboard-bar data-keyboard-sheet role="dialog" aria-label="兑换成外币" className="wallet-exchange-sheet" style={{boxSizing:"border-box",maxHeight:"calc(100% - 76px)",overflowY:"auto",fontFamily:"inherit",fontSize:scaled(13),background:"var(--wallet-surface,#fff)",padding:23,borderRadius:"25px 25px 0 0",width:"100%"}}><h2 style={{fontSize:scaled(16),fontWeight:600}}>兑换成外币</h2><p style={{color:"var(--wallet-secondary,#888)"}}>可用 {formatCurrencyAmount(availableToExchange(fxFrom),fxFrom)}</p><label style={field}>兑换金额（{fxFrom}）<input className={inputClass} type="number" min="0" value={fxAmount} onChange={e=>setFxAmount(e.target.value)}/></label><button type="button" style={{...button,padding:"6px 12px",marginBottom:12}} onClick={()=>setFxAmount(String(availableToExchange(fxFrom)))}>全部余额</button><label style={field}>目标币种<select className={inputClass} value={fxTo||""} onChange={e=>setFxTo(e.target.value as WalletCurrency)}>{!fxTo&&<option value="">请选择币种</option>}{[wallet.primaryCurrency,...(wallet.commonCurrencies||[])].filter((c,i,a)=>c!==fxFrom&&a.indexOf(c)===i).map(c=><option value={c} key={c}>{names[c]} · {c}</option>)}</select></label><p style={{color:"var(--wallet-secondary,#888)"}}>预计获得：{fxTo&&Number(fxAmount)>0?formatCurrencyAmount(exchangeWalletAmount(Number(fxAmount),fxFrom,fxTo),fxTo):"—"}<br/>按钱包固定参考汇率，非银行实时汇率。实际入账后只记一条橙色兑换流水。</p>{error&&<p role="alert" style={{color:"var(--wallet-expense,#b33)"}}>{error}</p>}<div className="chat-wallet-exchange-actions" style={{display:"flex",gap:9}}><button type="button" style={{...button,flex:1,background:"var(--wallet-soft,#ddd)",color:"var(--wallet-text,#222)"}} onClick={()=>setFxFrom(null)}>取消</button><button type="button" style={{...button,flex:1}} disabled={fxBusy||!fxTo||!Number.isFinite(Number(fxAmount))||Number(fxAmount)<=0} onClick={submitExchange}>确认兑换</button></div></div></div>}
    {editCurrency && <div onClick={() => setEditCurrency(null)} style={{ position: "absolute", inset: 0, zIndex: 51, background: "#0008", display: "flex", alignItems: "flex-end" }}><div onClick={e => e.stopPropagation()} data-keyboard-bar data-keyboard-sheet role="dialog" aria-label="设置基础余额" style={{ background: "var(--wallet-surface, #fff)", padding: 23, borderRadius: "25px 25px 0 0", width: "100%" }}><h2>{names[editCurrency]} · 基础余额</h2><p style={{ color: "var(--wallet-secondary, #888)", fontSize: 12 }}>调整储蓄卡基础余额，会在流水里保留一条调整记录。</p><input className={inputClass} type="number" min="0" value={editAmount} onChange={e => setEditAmount(e.target.value)}/>{error && <p style={{ color: "var(--wallet-expense, #b33)" }}>{error}</p>}<button type="button" onClick={saveBase} style={{ ...button, width: "100%", marginTop: 15 }}>保存</button></div></div>}
    {selected && readOnly && (
      <WalletTransactionReceipt
        transaction={selected}
        accountName={selected.credit || selected.cardId === "wallet_credit_card"
          ? "信用卡"
          : wallet.cards.find(item => item.id === selected.cardId)?.title
            || wallet.cards.find(item => item.id === wallet.defaultCardId)?.title
            || "日常账户"}
        defaultCurrency={wallet.primaryCurrency}
        onClose={() => setSelected(null)}
      />
    )}
    {selected && !readOnly && <div onClick={() => setSelected(null)} style={{ position: "absolute", inset: 0, zIndex: 55, background: "#0009", display: "grid", placeItems: "center", padding: 24 }}><div onClick={e => e.stopPropagation()} role="dialog" aria-label="流水详情" style={{ background: "var(--wallet-surface, #fff)", borderRadius: 24, padding: 24, width: "100%", maxWidth: 380, boxShadow: "0 24px 55px #0003" }}><div style={{ color: "var(--wallet-secondary, #888)", fontSize: 12 }}>{selected.credit ? "信用卡" : "储蓄卡"} · {selected.source === "generated" ? "生活流水" : selected.source === "manual" ? "手动记账" : "实际交易"}</div><h2 style={{ margin: "12px 0" }}>{selected.title}</h2><strong style={{ color: selected.kind==="currency_exchange" ? "#e39823" : selected.credit ? selected.amount > 0 ? "var(--wallet-expense, #d45150)" : "var(--wallet-income, #218b64)" : selected.amount >= 0 ? "var(--wallet-income, #218b64)" : "var(--wallet-expense, #d45150)", fontSize: scaled(22) }}>{selected.kind==="currency_exchange" ? `${formatCurrencyAmount(Math.abs(selected.amount),selected.currency||"CNY")} → ${formatCurrencyAmount(selected.exchangeToAmount||0,selected.exchangeToCurrency||wallet.primaryCurrency)}` : `${selected.amount>0?"+":""}${formatCurrencyAmount(selected.amount,selected.currency||"CNY")}`}</strong><p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.7, fontSize: scaled(12) }}>{selected.detail}</p><p style={{ color: "var(--wallet-secondary, #777)", fontSize: 12 }}>时间：{new Date(selected.createdAt).toLocaleString("zh-CN")}<br/>分类：{selected.category}{selected.originalCurrency && <><br/>原价：{formatCurrencyAmount(selected.originalAmount || 0, selected.originalCurrency)}<br/>参考换算：{selected.exchangeRate?.toFixed(4) || "—"}</>}</p><button type="button" onClick={() => setSelected(null)} style={{ ...button, width: "100%" }}>关闭</button></div></div>}
  </div>;
}
