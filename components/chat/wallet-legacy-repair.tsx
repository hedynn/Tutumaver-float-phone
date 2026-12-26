"use client";

import { useEffect, useRef, useState } from "react";
import { ContentDialog } from "@/components/ui/modal";
import { formatCurrencyAmount, roundWalletMoney } from "@/lib/wallet-storage";
import { inspectLegacyOrphanChatDebits, isLegacyOrphanDebitCandidate, repairLegacyOrphanChatDebits } from "@/lib/chat-wallet-legacy-repair";
import type { WalletState, WalletTransaction, WalletCurrency } from "@/lib/wallet-types";
import styles from "./wallet-ledger.module.css";

export function WalletLegacyRepair({ ownerId, wallet, onRepaired }: {
  ownerId: string; wallet: WalletState; onRepaired: (state: WalletState) => void;
}) {
  const [open, setOpen] = useState(false);
  const [candidates, setCandidates] = useState<WalletTransaction[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const lock = useRef(false);
  const hasLegacy = wallet.transactions.some(isLegacyOrphanDebitCandidate);
  const picked = candidates.filter(tx => selected.has(tx.id));
  const totals = new Map<WalletCurrency, number>();
  for (const tx of picked) {
    const currency = tx.currency!;
    totals.set(currency, roundWalletMoney((totals.get(currency) || 0) + Math.abs(tx.amount), currency));
  }
  const summary = Array.from(totals, ([currency, amount]) => formatCurrencyAmount(amount, currency)).join(" / ");

  async function inspect() {
    if (lock.current) return;
    lock.current = true;
    setOpen(true); setBusy(true); setError(""); setSuccess(""); setSelected(new Set()); setCandidates([]); setConfirming(false);
    try { const rows = await inspectLegacyOrphanChatDebits(ownerId); if (mounted.current) setCandidates(rows); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "核对旧账单失败，请重试。"); }
    finally { lock.current = false; setBusy(false); }
  }

  async function confirm() {
    if (lock.current || !picked.length) return;
    if (!confirming) { setConfirming(true); return; }
    lock.current = true; setBusy(true); setError("");
    try {
      const state = await repairLegacyOrphanChatDebits(ownerId, picked);
      if (mounted.current) {
        onRepaired(state); setSuccess(`已修复 ${picked.length} 笔，原账户已恢复 ${summary}。其他流水未修改。`);
        setConfirming(false); setCandidates([]); setSelected(new Set());
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "未修复任何账单，请重新核对。");
      setConfirming(false);
    } finally { lock.current = false; setBusy(false); }
  }

  if (!hasLegacy && !open) return null;
  return <>
    {hasLegacy && <button type="button" className={styles.legacyRepairAction} onClick={() => void inspect()}>核对旧版扣款</button>}
    {open && <ContentDialog
      title={success ? "修复完成" : confirming ? "确认修复所选扣款" : "核对旧版扣款"}
      confirmLabel={success ? "完成" : busy ? "正在处理…" : confirming ? "确认修复" : "继续"}
      cancelLabel={success ? "" : confirming ? "返回" : "取消"}
      confirmDisabled={!success && (busy || !picked.length)}
      cancelButtonDisabled={busy}
      onConfirm={() => { if (success) setOpen(false); else void confirm(); }}
      onCancel={() => { if (!lock.current) setOpen(false); }}
      onCancelButton={() => { if (!lock.current) confirming ? setConfirming(false) : setOpen(false); }}
    >
      <div className={styles.legacyRepairBody}>
        <p>{success || (confirming
          ? `将恢复所选 ${picked.length} 笔扣款，共 ${summary}，并移除这几笔遗留流水。其他账单和聊天记录不变。`
          : "仅列出旧版聊天中找不到原卡、未核对到领取或退款凭据的扣款。请只勾选确定由重回遗留的记录，正常交易不要选择。")}</p>
        {!confirming && !success && <div className={styles.legacyRepairList}>
          {!busy && !candidates.length && !error && <p>没有符合条件的遗留扣款。</p>}
          {candidates.map(tx => <button type="button" key={tx.id} aria-pressed={selected.has(tx.id)} disabled={busy}
              className={styles.legacyRepairRow} onClick={() => setSelected(previous => {
                const next = new Set(previous); next.has(tx.id) ? next.delete(tx.id) : next.add(tx.id); return next;
              })}>
            <span className={styles.legacyRepairCheck} aria-hidden="true">{selected.has(tx.id) ? "✓" : ""}</span>
            <span className={styles.legacyRepairInfo}>
              <strong>{tx.title}</strong>
              <small>{new Date(tx.createdAt).toLocaleString("zh-CN", { hour12: false })} · {wallet.cards.find(card => card.id === tx.cardId)?.title || "原扣款账户"}</small>
            </span>
            <strong>{formatCurrencyAmount(Math.abs(tx.amount), tx.currency!)}</strong>
          </button>)}
        </div>}
        {picked.length > 0 && !confirming && <p className={styles.legacyRepairSummary}>已选 {picked.length} 笔 · {summary}</p>}
        {error && <p role="alert" className={styles.entryError}>{error}</p>}
      </div>
    </ContentDialog>}
  </>;
}
