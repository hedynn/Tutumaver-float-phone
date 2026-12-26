"use client";

import { useMemo, useState } from "react";
import { WalletBankCard } from "./wallet-bank-card";
import { customNameKey, formatWalletCustomAmount, type WalletCustomDraft } from "@/lib/wallet-custom-currency";
import { suggestWalletCurrencies } from "@/lib/wallet-currency-recommendations";
import { WALLET_CURRENCIES, recordWalletCustomEntry, saveWalletCustomCurrency, setWalletDefaultSettlementCurrency } from "@/lib/wallet-storage";
import type { WalletCurrency, WalletState } from "@/lib/wallet-types";
import styles from "./wallet-custom-currencies.module.css";

type Props = { wallet: WalletState; ownerId?: string; userIdentityId?: string; ownerName?: string; readOnly?: boolean; hideBalances?: boolean; onSelectEntry?: (accountId: string, entryId: string) => void; onChange: (wallet: WalletState) => void };
type Finish = NonNullable<WalletCustomDraft["cardFinish"]>;
const finishes: { id: Finish; name: string }[] = [
  { id: "black", name: "曜石黑" }, { id: "green", name: "松石绿" },
  { id: "red", name: "酒红漆" }, { id: "white", name: "珍珠白" },
];
const empty = (): WalletCustomDraft => ({ name: "", unit: "", side: "after", digits: 2, rate: null, cardFinish: "black" });

const fiatNames: Record<WalletCurrency, string> = { CNY: "人民币", KRW: "韩元", JPY: "日元", USD: "美元", EUR: "欧元", HKD: "港币", TWD: "新台币", AUD: "澳元" };

/** One explicit preference for chat and asset generation; standard-only apps
 * continue to use the retained fiat settlement currency. */
export function WalletDefaultCurrencySelect({ wallet, ownerId, userIdentityId, onChange }: Props) {
  const [error, setError] = useState("");
  const custom = wallet.customAccounts?.find(account => account.id === wallet.preferredCustomAccountId);
  return <div className={styles.defaultCurrency}>
    <label>默认结算币种<select className="ui-input" value={custom ? `custom:${custom.id}` : `fiat:${wallet.primaryCurrency}`} onChange={event => {
      const value = event.target.value;
      const choice = value.startsWith("custom:") ? { customId: value.slice(7) } : { standardCurrency: value.slice(5) as WalletCurrency };
      const result = setWalletDefaultSettlementCurrency(choice, ownerId, userIdentityId);
      if (result.ok) { onChange(result.state); setError(""); } else setError(result.error || "设置失败");
    }}>
      <optgroup label="法定货币">{WALLET_CURRENCIES.map(currency => <option key={currency} value={`fiat:${currency}`}>{fiatNames[currency] ? `${fiatNames[currency]} · ${currency}` : currency}</option>)}</optgroup>
      {!!wallet.customAccounts?.length && <optgroup label="自定义货币">{wallet.customAccounts.map(account => <option key={account.id} value={`custom:${account.id}`}>{account.name}</option>)}</optgroup>}
    </select></label>
    <p className={styles.hint}>聊天转账、红包和资产生成使用所选币种。切换不改变现有余额和流水。{custom ? `购物等仅支持法币的功能仍使用${fiatNames[wallet.primaryCurrency] || wallet.primaryCurrency}。` : ""}</p>
    {error && <p className={styles.error} role="alert">{error}</p>}
  </div>;
}

export function WalletCustomSettings({ wallet, ownerId, userIdentityId, ownerName, hideBalances = false, onChange }: Props) {
  const [draft, setDraft] = useState<WalletCustomDraft | null>(null);
  const [editing, setEditing] = useState<string>();
  const [rate, setRate] = useState("");
  const [error, setError] = useState("");
  const worldbookSuggestions = useMemo(() => suggestWalletCurrencies(ownerId), [ownerId]);
  const existingNames = new Set((wallet.customAccounts || []).map(account => customNameKey(account.name)));
  const suggestions = worldbookSuggestions.filter(item => !existingNames.has(customNameKey(item.name)));
  const lockedIdentity = !!editing && !!wallet.customAccounts?.find(account => account.id === editing)?.entries.length;
  const start = (value: WalletCustomDraft, id?: string) => {
    setDraft({ ...value, cardFinish: value.cardFinish || "black" }); setEditing(id);
    setRate(value.rate == null ? "" : String(value.rate)); setError("");
  };
  const submit = () => {
    if (!draft) return;
    if (rate.trim() && (!/^\d+(?:\.\d{1,8})?$/.test(rate.trim()) || Number(rate) <= 0)) { setError("汇率请填写正数，最多八位小数，或留空。"); return; }
    const result = saveWalletCustomCurrency({ ...draft, unit: draft.unit.trim() || draft.name.trim(), rate: rate.trim() ? Number(rate) : null }, ownerId, userIdentityId, editing);
    if (!result.ok) { setError(result.error || "保存失败"); return; }
    onChange(result.state); setDraft(null); setError("");
  };
  return <section className={styles.settings} aria-label="自定义货币设置">
    <div className={styles.heading}><b>自定义货币</b><button type="button" onClick={() => start(empty())}>添加货币</button></div>
    <p className={styles.hint}>没有设置汇率时单独记账，不计入折算总额。</p>
    {suggestions.length > 0 && <div className={styles.recommend}><b>世界书推荐</b>{suggestions.map((item, index) => <div className={styles.row} key={`${item.name}-${index}`}><span>{item.name}</span><button type="button" onClick={() => start(item)}>采用并设置</button></div>)}<small>仅供参考，确认保存后才会添加。</small></div>}
    {(wallet.customAccounts || []).map(account => <div className={styles.accountRow} key={account.id}>
      <button type="button" onClick={() => start(account, account.id)}>{account.name}{hideBalances ? ` · ${account.unit}` : ` · ${formatWalletCustomAmount(account, account.balanceMinor)}`}　›</button>
      {wallet.preferredCustomAccountId === account.id && <small>默认结算</small>}
    </div>)}
    {(wallet.customAccounts || []).length > 0 && <p className={styles.hint}>添加或编辑货币后，可在上方默认结算币种中选择。</p>}
    {!draft && error && <p role="alert" className={styles.error}>{error}</p>}
    {draft && <div className={styles.editor}>
      <div className={styles.heading}><b>{editing ? "编辑货币" : "添加货币"}</b><button type="button" onClick={() => setDraft(null)}>取消</button></div>
      <WalletBankCard kind="debit" bank="WALLET" localBank="自定义货币" holder={ownerName} account={draft.name || "货币名称"} number="" currency={draft.unit || draft.name || "币种"} customFinish={draft.cardFinish || "black"} settlementLabel={editing && wallet.preferredCustomAccountId === editing ? "默认结算" : "币种"}/>
      <div className={styles.swatches} role="group" aria-label="银行卡颜色">{finishes.map(f => <button type="button" key={f.id} aria-label={f.name} title={f.name} aria-pressed={(draft.cardFinish || "black") === f.id} onClick={() => (setError(""), setDraft({ ...draft, cardFinish: f.id }))}><span data-finish={f.id}/></button>)}</div>
      <label>货币名称<input className="ui-input" value={draft.name} maxLength={10} disabled={lockedIdentity} onChange={e => (setError(""), setDraft({ ...draft, name: e.target.value }))} placeholder="例如：星币"/></label>
      <label>单位或符号<input className="ui-input" value={draft.unit} maxLength={10} disabled={lockedIdentity} onChange={e => (setError(""), setDraft({ ...draft, unit: e.target.value }))} placeholder="默认使用货币名称"/></label>
      <label>显示位置<select className="ui-input" value={draft.side} onChange={e => (setError(""), setDraft({ ...draft, side: e.target.value as "before" | "after" }))}><option value="after">数字后</option><option value="before">数字前</option></select></label>
      <label>小数位数<select className="ui-input" value={draft.digits} disabled={lockedIdentity} onChange={e => (setError(""), setDraft({ ...draft, digits: Number(e.target.value) as 0 | 1 | 2 }))}><option value={0}>整数</option><option value={1}>1 位</option><option value={2}>2 位</option></select>{lockedIdentity && <small>已有流水，名称、单位和小数位数不可更改。</small>}</label>
      <label>1 单位折合人民币（可不填）<input className="ui-input" inputMode="decimal" value={rate} onChange={e => { setError(""); setRate(e.target.value); }} placeholder="留空则独立记账"/></label>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <button type="button" className={styles.primary} onClick={submit}>保存货币</button>
    </div>}
  </section>;
}

export function WalletCustomAccounts({ wallet, ownerId, userIdentityId, ownerName, readOnly, onSelectEntry, onChange }: Props) {
  const [selected, setSelected] = useState<string>();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [direction, setDirection] = useState<"in" | "out">("in");
  const [error, setError] = useState("");
  const accounts = wallet.customAccounts || [];
  if (!accounts.length) return null;
  const submit = () => {
    if (!selected || readOnly || !accounts.some(account => account.id === selected)) return;
    const value = amount.trim();
    if (!/^\d+(?:\.\d+)?$/.test(value) || Number(value) <= 0) { setError("请输入大于零的金额。"); return; }
    const result = recordWalletCustomEntry(selected, direction === "out" ? `-${value}` : value, note, ownerId, userIdentityId);
    if (!result.ok) { setError(result.error || "记账失败"); return; }
    onChange(result.state); setSelected(undefined); setAmount(""); setNote(""); setError("");
  };
  return <section className={styles.accounts}><h2>自定义货币</h2>{accounts.map(account => <article key={account.id} className={styles.account}>
    <WalletBankCard kind="debit" bank="WALLET" localBank="自定义货币" holder={ownerName} account={account.name} number="" currency={account.unit || account.name} customFinish={account.cardFinish || "black"} settlementLabel={wallet.preferredCustomAccountId === account.id ? "默认结算" : "币种"}/>
    <div className={styles.heading}><div><b>{account.name}</b><p>{formatWalletCustomAmount(account, account.balanceMinor)}{account.rate == null ? " · 独立记账" : ""}</p></div>{!readOnly && <button type="button" onClick={() => { setSelected(selected === account.id ? undefined : account.id); setAmount(""); setNote(""); setDirection("in"); setError(""); }}>记一笔</button>}</div>
    {selected === account.id && !readOnly && <div className={styles.editor}>
      <label>类型<select className="ui-input" value={direction} onChange={e => setDirection(e.target.value as "in" | "out")}><option value="in">收入</option><option value="out">支出</option></select></label>
      <label>金额<input className="ui-input" inputMode="decimal" value={amount} onChange={e => { setError(""); setAmount(e.target.value); }}/></label>
      <label>说明<input className="ui-input" value={note} onChange={e => { setError(""); setNote(e.target.value); }}/></label>
      {error && <p role="alert" className={styles.error}>{error}</p>}<button className={styles.primary} type="button" onClick={submit}>保存</button>
    </div>}
    {account.entries.length > 0 && <div className={styles.entries}>{account.entries.map(entry => <button type="button" className={`${styles.row} ${styles.entryRow}`} key={entry.id} onClick={() => onSelectEntry?.(account.id, entry.id)}><span>{entry.title || entry.note || "记账"}<small>{entry.historicalDay || new Date(entry.createdAt).toLocaleDateString()}</small></span><b>{entry.amountMinor > 0 ? "+" : ""}{formatWalletCustomAmount(entry.chat?.money || account, entry.amountMinor)}</b></button>)}</div>}
  </article>)}</section>;
}
