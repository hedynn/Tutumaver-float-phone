"use client";

import { useEffect, useId, useRef } from "react";
import { ReceiptText, X } from "lucide-react";
import { CheckPhoneBilingualText } from "@/components/checkphone/checkphone-bilingual-text";
import { formatCurrencyAmount } from "@/lib/wallet-storage";
import type { WalletCurrency, WalletTransaction } from "@/lib/wallet-types";
import styles from "./wallet-transaction-receipt.module.css";

type Props = {
  transaction: WalletTransaction;
  accountName: string;
  defaultCurrency: WalletCurrency;
  onClose: () => void;
};

function transactionNumber(id: string, date: Date): string {
  let hash = 0;
  for (let index = 0; index < id.length; index++) {
    hash = (Math.imul(31, hash) + id.charCodeAt(index)) | 0;
  }
  const digits = String(Math.abs(hash)).padStart(6, "0");
  if (Number.isNaN(date.getTime())) return `10${digits}00000000000000`;
  const time = [
    date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds(),
  ].map(value => String(value).padStart(2, "0")).join("");
  return `10${digits.slice(0, 2)}${date.getFullYear()}${time}${digits.slice(2)}`;
}

export function WalletTransactionReceipt({ transaction, accountName, defaultCurrency, onClose }: Props) {
  const headingId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  const date = new Date(transaction.createdAt);
  const currency = transaction.currency || defaultCurrency;
  const exchange = transaction.kind === "currency_exchange";
  const exchangeTotal = transaction.exchangeToCurrency && transaction.exchangeToAmount !== undefined
    ? formatCurrencyAmount(transaction.exchangeToAmount, transaction.exchangeToCurrency)
    : null;
  const absolute = formatCurrencyAmount(Math.abs(transaction.amount), currency);
  const sign = transaction.amount === 0 ? "" : transaction.amount > 0 ? "+" : "−";
  const amount = exchange && exchangeTotal ? `${absolute} → ${exchangeTotal}` : `${sign}${absolute}`;

  return (
    <div
      className={styles.backdrop}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section
        className={styles.paper}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        onKeyDown={event => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onClose();
          }
          if (event.key !== "Tab") return;
          const focusable = event.currentTarget.querySelectorAll<HTMLElement>("button, [tabindex='0']");
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey ? event.target === first : event.target === last) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
          }
        }}
      >
        <div className={styles.contents}>
          <button ref={closeRef} type="button" className={styles.close} onClick={onClose} aria-label="关闭小票">
            <X size={19} strokeWidth={1.8} />
          </button>
          <header className={styles.heading}>
            <ReceiptText size={24} strokeWidth={1.65} aria-hidden="true" />
            <h2 id={headingId}><CheckPhoneBilingualText text={transaction.title} tone="assets" /></h2>
            <span>{transaction.category || "交易"}</span>
          </header>
          <strong className={styles.amount}>{amount}</strong>
          <dl className={styles.rows}>
            <div><dt>交易时间</dt><dd>{Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { hour12: false })}</dd></div>
            <div><dt>关联账户</dt><dd>{accountName}</dd></div>
            <div><dt>交易单号</dt><dd className={styles.number}>{transactionNumber(transaction.id, date)}</dd></div>
            {transaction.originalCurrency && transaction.originalAmount !== undefined && (
              <div><dt>原币金额</dt><dd>{formatCurrencyAmount(transaction.originalAmount, transaction.originalCurrency)}</dd></div>
            )}
          </dl>
          {transaction.detail && (
            <div className={styles.note}>
              <span>记录说明</span>
              <p><CheckPhoneBilingualText text={transaction.detail} tone="assets" /></p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
