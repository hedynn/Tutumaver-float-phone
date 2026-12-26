import { Landmark, Wifi } from "lucide-react";
import styles from "./wallet-bank-card.module.css";

export function WalletBankCard({ id, active, kind, accountKind, bank, localBank, holder, account, number, currency, customFinish, settlementLabel }: {
  id?: string;
  active?: boolean;
  accountKind?: "cash" | "savings" | "investment";
  kind: "debit" | "credit";
  bank: string;
  localBank?: string;
  holder?: string;
  account?: string;
  number: string;
  currency: string;
  customFinish?: "black" | "green" | "red" | "white";
  settlementLabel?: string;
}) {
  const tail = number.match(/\d{4}\s*$/)?.[0].trim();
  const isCredit = kind === "credit";
  const cardType = isCredit ? "信用卡" : accountKind === "investment" ? "投资账户" : accountKind === "cash" ? "流动账户" : "储蓄卡";

  return (
    <article className={styles.card} data-card-kind={kind} data-account-id={id} data-account-kind={accountKind} data-active={active} data-custom-finish={customFinish}>
      <div className={styles.heading}>
        <div className={styles.issuer}>
          <span className={styles.issuerMark} aria-hidden="true"><Landmark size={19} strokeWidth={1.5} /></span>
          <div className={styles.issuerNames}>
            <strong>{bank}</strong>
            {localBank && <span>{localBank}</span>}
          </div>
        </div>
        <span className={styles.cardType}>{cardType}</span>
      </div>
      <div className={styles.hardware} aria-hidden="true">
        <span className={styles.chip} />
        <Wifi className={styles.contactless} size={21} strokeWidth={1.65} />
      </div>
      <div className={styles.number} aria-label={tail ? `尾号 ${tail}` : "卡号已隐藏"}>
        <span aria-hidden="true">••••</span>
        <span aria-hidden="true">••••</span>
        <span aria-hidden="true">••••</span>
        <span aria-hidden="true">{tail ?? "••••"}</span>
      </div>
      <div className={styles.details}>
        <div className={styles.holder}>
          <span>{accountKind && account ? (holder || "ACCOUNT") : holder ? "CARDHOLDER" : "ACCOUNT"}</span>
          <strong>{accountKind && account ? account : holder || account || cardType}</strong>
        </div>
        <div className={styles.settlement}>
          <span>{settlementLabel ?? (isCredit ? "按币种还款" : "默认结算")}</span>
          <strong>{currency}</strong>
        </div>
      </div>
    </article>
  );
}
