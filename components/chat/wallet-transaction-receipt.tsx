"use client";

import { useEffect, useId, useRef } from "react";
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

// Code 39 uses nine alternating bars and spaces per character, plus a gap.
const receiptDigits = ["nnnwwnwnn", "wnnwnnnnw", "nnwwnnnnw", "wnwwnnnnn", "nnnwwnnnw", "wnnwwnnnn", "nnwwwnnnn", "nnnwnnwnw", "wnnwnnwnn", "nnwwnnwnn"];
const receiptStop = "nwnnwnwnn";

function TransactionBarcode({ number }: { number: string }) {
  const patterns = [receiptStop, ...Array.from(number, digit => receiptDigits[Number(digit)]), receiptStop];
  const bars = [];
  let x = 10;
  for (const pattern of patterns) {
    for (const [index, width] of Array.from(pattern).entries()) {
      const units = width === "w" ? 2 : 1;
      if (index % 2 === 0) bars.push(<rect key={x} x={x} y="0" width={units} height="28" />);
      x += units;
    }
    x++;
  }
  return <svg className={styles.barcode} viewBox={`0 0 ${x + 9} 28`} preserveAspectRatio="none" aria-hidden="true">{bars}</svg>;
}

export function WalletTransactionReceipt({ transaction, accountName, defaultCurrency, onClose }: Props) {
  const headingId = useId();
  const paperRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const opener = document.activeElement;
    paperRef.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  const date = new Date(transaction.createdAt);
  const number = transactionNumber(transaction.id, date);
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
        ref={paperRef}
        className={styles.paper}
        tabIndex={-1}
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
          if (event.target === event.currentTarget || (event.shiftKey ? event.target === first : event.target === last)) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
          }
        }}
      >
        <div className={styles.contents}>
          <header className={styles.heading}>
            <h2 id={headingId}><CheckPhoneBilingualText text={transaction.title} tone="assets" /></h2>
            <span>{transaction.category || "交易"}</span>
          </header>
          <dl className={styles.rows}>
            <div><dt>交易时间</dt><dd>{Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", { hour12: false })}</dd></div>
            <div><dt>关联账户</dt><dd>{accountName}</dd></div>
            <div><dt>交易单号</dt><dd className={styles.number}>{number}</dd></div>
            {transaction.originalCurrency && transaction.originalAmount !== undefined && (
              <>
                <div><dt>原币金额</dt><dd>{formatCurrencyAmount(transaction.originalAmount, transaction.originalCurrency)}</dd></div>
                {transaction.exchangeRate !== undefined && <div><dt>参考汇率</dt><dd>{transaction.exchangeRate.toFixed(4)}</dd></div>}
              </>
            )}
          </dl>
          {transaction.detail && (
            <div className={styles.note}>
              <span>记录说明</span>
              <p><CheckPhoneBilingualText text={transaction.detail} tone="assets" /></p>
            </div>
          )}
          <div className={styles.total}>
            <span>{exchange ? "兑换金额" : "合计"}</span>
            <strong className={styles.amount}>{amount}</strong>
          </div>
          {/^[0-9]+$/.test(number) && <TransactionBarcode number={number} />}
        </div>
      </section>
    </div>
  );
}
