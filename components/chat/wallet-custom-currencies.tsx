"use client";

import { useMemo, useState } from "react";
import { WalletCustomBankCard } from "./wallet-bank-card";
import { customNameKey, formatWalletCustomAmount, type WalletCustomDraft } from "@/lib/wallet-custom-currency";
import { getWalletCurrencySuggestions } from "@/lib/wallet-currency-recommendations";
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
  const [rateDirty, setRateDirty] = useState(false);
  const [error, setError] = useState("");
  const [recommendationRevision, setRecommendationRevision] = useState(0);
  const { suggestions: worldbookSuggestions, boundBookCount, hasConflicts, hasUnsupportedPrecision } = useMemo(() => getWalletCurrencySuggestions(ownerId), [ownerId, recommendationRevision]);
  const existingNames = new Set((wallet.customAccounts || []).map(account => customNameKey(account.name)));
  const suggestions = worldbookSuggestions.filter(item => !existingNames.has(customNameKey(item.name)));
  const lockedIdentity = !!editing && !!wallet.customAccounts?.find(account => account.id === editing)?.entries.length;
  const start = (value: WalletCustomDraft, id?: string) => {
    setDraft({ name: value.name, unit: value.unit, side: value.side, digits: value.digits, rate: value.rate, cardFinish: value.cardFinish || "black" }); setEditing(id);
    setRate(value.rate == null ? "" : value.rate.toLocaleString("en-US", { useGrouping:false, maximumSignificantDigits:17 })); setRateDirty(false); setError("");
  };
  const submit = () => {
    if (!draft) return;
    if (rateDirty && rate.trim() && (!/^\d+(?:\.\d{1,8})?$/.test(rate.trim()) || Number(rate) <= 0)) { setError("汇率请填写正数，最多八位小数，或留空。"); return; }
    const result = saveWalletCustomCurrency({ ...draft, unit: draft.unit.trim() || draft.name.trim(), rate: rateDirty ? (rate.trim() ? Number(rate) : null) : draft.rate }, ownerId, userIdentityId, editing);
    if (!result.ok) { setError(result.error || "保存失败"); return; }
    onChange(result.state); setDraft(null); setError("");
  };
  return <section className={styles.settings} aria-label="自定义货币设置">
    <div className={styles.heading}><b>自定义货币</b><button type="button" onClick={() => start(empty())}>添加货币</button></div>
    <p className={styles.hint}>没有设置汇率时单独记账，不计入折算总额。</p>
    <div className={styles.recommend} aria-label="世界书推荐">
      <div className={styles.heading}><b>世界书推荐</b><button type="button" onClick={() => setRecommendationRevision(value => value + 1)}>重新识别</button></div>
      {suggestions.length > 0 ? suggestions.map(item => <div className={styles.row} key={customNameKey(item.name)}><div className={styles.recommendInfo}><b>{item.name}</b><small>{item.sourceLabel}</small></div><button type="button" onClick={() => start(item)}>采用并设置</button></div>) : <p className={styles.hint}>{boundBookCount === 0 ? "当前账户未绑定世界书。" : worldbookSuggestions.length > 0 ? "已识别的货币均已添加。" : "没有识别到明确的自定义货币。"}</p>}
      {hasConflicts && <p className={styles.hint}>同名货币的定义存在冲突，暂不推荐，请核对世界书。</p>}
      {hasUnsupportedPrecision && <p className={styles.hint}>世界书中有货币的小数位数超出现有支持范围（0–2 位），暂不推荐。</p>}
      <small>仅供参考，确认保存后才会添加。</small>
    </div>
    {(wallet.customAccounts || []).map(account => <div className={styles.accountRow} key={account.id}>
      <button type="button" onClick={() => start(account, account.id)}>{account.name}{hideBalances ? ` · ${account.unit}` : ` · ${formatWalletCustomAmount(account, account.balanceMinor)}`}　›</button>
      {wallet.preferredCustomAccountId === account.id && <small>默认结算</small>}
    </div>)}
    {(wallet.customAccounts || []).length > 0 && <p className={styles.hint}>添加或编辑货币后，可在上方默认结算币种中选择。</p>}
    {!draft && error && <p role="alert" className={styles.error}>{error}</p>}
    {draft && <div className={styles.editor}>
      <div className={styles.heading}><b>{editing ? "编辑货币" : "添加货币"}</b><button type="button" onClick={() => setDraft(null)}>取消</button></div>
      <WalletCustomBankCard finish={draft.cardFinish || "black"} name={draft.name.trim() || "货币名称"} holder={ownerName} preview amount={formatWalletCustomAmount({ ...draft, unit: draft.unit.trim() || draft.name.trim() || "币种" }, 1280 * 10 ** draft.digits)}/>
      <div className={styles.swatches}><b>{finishes.find(f => f.id === (draft.cardFinish || "black"))?.name}</b><div role="group" aria-label="银行卡颜色">{finishes.map(f => <button type="button" key={f.id} aria-label={f.name} title={f.name} aria-pressed={(draft.cardFinish || "black") === f.id} onClick={() => (setError(""), setDraft({ ...draft, cardFinish: f.id }))}><span data-finish={f.id}/></button>)}</div></div>
      <label>货币名称<input className="ui-input" value={draft.name} maxLength={24} disabled={lockedIdentity} onChange={e => (setError(""), setDraft({ ...draft, name: e.target.value }))} placeholder="例如：星币"/></label>
      <label>单位或符号<input className="ui-input" value={draft.unit} maxLength={12} disabled={lockedIdentity} onChange={e => (setError(""), setDraft({ ...draft, unit: e.target.value }))} placeholder="默认使用货币名称"/></label>
      <label>显示位置<select className="ui-input" value={draft.side} onChange={e => (setError(""), setDraft({ ...draft, side: e.target.value as "before" | "after" }))}><option value="after">数字后</option><option value="before">数字前</option></select></label>
      <label>小数位数<select className="ui-input" value={draft.digits} disabled={lockedIdentity} onChange={e => (setError(""), setDraft({ ...draft, digits: Number(e.target.value) as 0 | 1 | 2 }))}><option value={0}>整数</option><option value={1}>1 位</option><option value={2}>2 位</option></select>{lockedIdentity && <small>已有流水，名称、单位和小数位数不可更改。</small>}</label>
      <label>1 单位折合人民币（可不填）<input className="ui-input" inputMode="decimal" value={rate} onChange={e => { setError(""); setRate(e.target.value); setRateDirty(true); }} placeholder="留空则独立记账"/></label>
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
    <WalletCustomBankCard finish={account.cardFinish || "black"} name={account.name} holder={ownerName} isDefault={wallet.preferredCustomAccountId === account.id} amount={formatWalletCustomAmount(account, account.balanceMinor)}/>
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
