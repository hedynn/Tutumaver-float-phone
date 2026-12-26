import { Landmark, Wifi } from "lucide-react";
import styles from "./wallet-bank-card.module.css";

export function WalletBankCard({ id, active, kind, accountKind, bank, localBank, holder, account, number, currency, settlementLabel }: {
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
  settlementLabel?: string;
}) {
  const tail = number.match(/\d{4}\s*$/)?.[0].trim();
  const isCredit = kind === "credit";
  const cardType = isCredit ? "信用卡" : accountKind === "investment" ? "投资账户" : accountKind === "cash" ? "流动账户" : "储蓄卡";

  return (
    <article className={styles.card} data-card-kind={kind} data-account-id={id} data-account-kind={accountKind} data-active={active}>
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


export type WalletCustomCardFinish = "black" | "green" | "red" | "white";

/** The exact four engravings approved in the v19 card preview (designs 2/3/6/7).
 * These are material textures, not illustrations or bank marks. */
function CustomCardEngraving({ finish }: { finish: WalletCustomCardFinish }) {
  const range = (length: number) => Array.from({length}, (_, index) => index);
  return <svg className={styles.engraving} aria-hidden="true" viewBox="0 0 400 252" preserveAspectRatio="none" focusable="false">
    {finish === "black" && <g transform="translate(326 102) rotate(24)">{range(35).map(j => <rect key={j} x="-83" y="-83" width="166" height="166" rx="24" transform={`rotate(${j*2.5}) scale(${1-.019*j})`}/>)}</g>}
    {finish === "green" && range(41).map(j => <path key={j} d={`M-10 ${196+j*2}C135 ${280-j*3} 162 ${35+j*6} 250 ${79+j*3}S333 ${11+j*4} 420 ${23+j*3}`}/>)}
    {finish === "red" && range(15).map(j => <path key={j} d={`M${184+j*11} -10 L${67+j*11} 260`}/>)}
    {finish === "white" && <><path strokeWidth="1.2" d="M0 205H400 M0 213H400"/>{range(17).map(j => <path key={j} d={`M0 ${215+j*2.7}H400`}/>)}</>}
  </svg>;
}

/** Custom currencies have no issued bank or card number. Keep the physical-card
 * visual, but label it with real currency information rather than inventing an issuer. */
export function WalletCustomBankCard({ finish, name, holder, amount, preview = false, isDefault = false }: {
  finish: WalletCustomCardFinish; name: string; holder?: string; amount: string; preview?: boolean; isDefault?: boolean;
}) {
  const longAmount = Array.from(amount).length > 13;
  return <article className={`${styles.card} ${styles.customCard}`} data-custom-finish={finish} data-long-name={Array.from(name).length > 10 || undefined} aria-label={`${name} · ${preview ? "币种预览" : "币种账户"}`}>
    <CustomCardEngraving finish={finish}/>
    <div className={styles.heading}>
      <div className={styles.issuer}>
        <span className={styles.issuerMark} aria-hidden="true"><Landmark size={17} strokeWidth={1.45}/></span>
        <div className={styles.issuerNames}><strong title={name}>{name}</strong><span>自定义货币</span></div>
      </div>
      <span className={styles.cardType}>{preview ? "币种预览" : isDefault ? "默认结算" : "币种账户"}</span>
    </div>
    <div className={styles.hardware} aria-hidden="true"><span className={styles.chip}/><Wifi className={styles.contactless} size={21} strokeWidth={1.6}/></div>
    <div className={styles.number} aria-hidden="true"><span>••••</span><span>••••</span><span>••••</span><span>••••</span></div>
    <div className={styles.details}>
      <div className={styles.holder}><span>{holder || "币种账户"}</span><strong title={name}>{name}</strong></div>
      <div className={styles.settlement}><span>{preview ? "金额示例" : "币种余额"}</span><strong className={longAmount ? styles.longAmount : undefined}>{amount}</strong></div>
    </div>
  </article>;
}
