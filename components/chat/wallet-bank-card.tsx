import styles from "./wallet-bank-card.module.css";

export function WalletBankCard({ kind, bank, number, currency }: {
  kind: "debit" | "credit";
  bank: string;
  number: string;
  currency: string;
}) {
  const tail = number.match(/\d{4}\s*$/)?.[0].trim();
  return (
    <article className={styles.card} data-card-kind={kind}>
      <div className={styles.heading}>
        <strong>{bank}</strong>
        <span>{kind === "credit" ? "信用卡" : "储蓄卡"}</span>
      </div>
      <div className={styles.chip} aria-hidden="true"><i /></div>
      <div className={styles.number} aria-label={tail ? `尾号 ${tail}` : "卡号已隐藏"}>
        <span aria-hidden="true">••••　••••　••••　{tail ?? "••••"}</span>
      </div>
      <div className={styles.details}>
        <span>{kind === "credit" ? "按币种还款" : "默认结算"}</span>
        <strong>{currency}</strong>
      </div>
    </article>
  );
}
