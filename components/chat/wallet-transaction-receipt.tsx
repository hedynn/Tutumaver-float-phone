"use client";

import "@/styles/wallet-slips.css";
import { balancedItems, fuelDetailFields, getReceiptMasthead, resolveFuelReceiptHeading, resolveSlip, slipFields, type Slip } from "@/lib/wallet-slip";
import { Fragment, type CSSProperties, useEffect, useId, useRef } from "react";
import { CheckPhoneBilingualText } from "@/components/checkphone/checkphone-bilingual-text";
import { splitBilingualText } from "@/lib/bilingual-text";
import { formatCurrencyAmount } from "@/lib/wallet-storage";
import type { WalletCurrency, WalletTransaction } from "@/lib/wallet-types";
import styles from "./wallet-transaction-receipt.module.css";
import type { ChatPaymentReceiptProjection } from "@/lib/chat-payment-receipt";

type Props = {
  transaction: WalletTransaction;
  accountName: string;
  defaultCurrency: WalletCurrency;
  onClose: () => void;
  chatPayment?: ChatPaymentReceiptProjection;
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
  return <svg className={styles.barcode+" bar"} viewBox={`0 0 ${x + 9} 28`} preserveAspectRatio="none" aria-hidden="true">{bars}</svg>;
}

function paperFolds(id:string,i:number){
const patterns=[
[[176,31],[185,70],[78,38],[139,89]],
[[187,43],[115,76],[42,12]],
[[94,36],[177,58],[218,86]],
[[174,24],[182,49],[178,77],[73,70]],
[[82,54],[169,40],[149,84]],
[[181,47],[94,72]],
[[176,33],[183,69],[131,16]],
[[91,49],[190,72],[152,24]]]
let seed=0
for(const c of id)seed=(seed*31+Number(c))>>>0
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
return patterns[i % patterns.length].map(([angle,pos])=>{
const x=pos+Math.floor(rand()*7)-3,flip=rand()<.5,a=angle+Math.floor(rand()*5)-2+(flip?180:0),p=flip?100-x:x
const shade=(.08+rand()*.09).toFixed(2)
return 'linear-gradient('+a+'deg,transparent '+(p-6)+'%,rgba(65,50,30,.035) '+(p-1.6)+'%,rgba(55,44,32,'+shade+') '+p+'%,#ffffffa1 '+(p+.52)+'%,transparent '+(p+4)+'%)'
}).join(',')
}
const paperTypes:Record<string,string> = {market:"market",toll:"study stub toll",florist:"real florist",retail:"retail",dining:"dining",interest:"bank deposit",dividend:"bank fund",repayment:"repay",
  parking:"parking",fuel:"fuel",utility:"utility",service:"service",general:"general",income:"bank income",exchange:"exchange",
  bond:"bank income bond",fundReturn:"bank yield-slip",maturity:"bank maturity",trade:"bank trade"};
const points=Array.from({length:53},(_,j)=>[j*100/52,j%2?0:5]);
const cut="polygon("+points.map(([x,y])=>x+"% "+y+"px").concat(points.reverse().map(([x,y])=>x+"% calc(100% - "+y+"px)")).join(",")+")";

function PrintedSlip({slip,transaction:t,currency,number,accountName,headingId,amount,time}:{
  slip:Slip; transaction:WalletTransaction; currency:WalletCurrency; number:string; accountName:string; headingId:string; amount:string; time:string;
}) {
  const {type}=slip, labels=slipFields[type] || {};
  const bank=paperTypes[type].startsWith("bank ");
  const value=(k:string)=>String(slip[k] || "");
  const line=(label:string,v:string)=><div className="line" key={label}><span>{label}</span><span>{v}</span></div>;
  const rows=(keys:string[])=>keys.filter(value).map(k=>line(labels[k],value(k)));
  const cells=(keys:string[])=>keys.filter(value).map(k=><div key={k}><small>{labels[k]}</small><b>{value(k)}</b></div>);
  const fields=Object.keys(labels).filter(value);
  const basic=<>{line("交易时间",time)}{line("关联账户",accountName)}
    {t.originalCurrency && t.originalAmount!==undefined && line("原币金额",formatCurrencyAmount(t.originalAmount,t.originalCurrency))}
    {t.exchangeRate!==undefined && line("参考汇率",t.exchangeRate.toFixed(4))}
  </>;
  const category=t.category || "交易";
  const items=balancedItems(slip,t.amount,currency);
  const captions:Record<string,string>={service:"服务结算", general:"交易凭条", exchange:"兑换回单"};
  const sum=type==="exchange"?"兑换金额":type==="general"?"交易金额":type==="toll"?"通行费合计":type==="florist" && /尾款/.test(t.title+t.detail)?"尾款合计":"实付合计";
  const { heading, subtitle } = getReceiptMasthead(t.title, slip, !!splitBilingualText(t.title));
  const title=<h2 id={headingId}>{type==="market" && <svg className="logo" viewBox="0 0 52 40" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M7 17H45L40 35H12ZM13 17L20 6M39 17L32 6M18 22L19 30M26 22V30M34 22L33 30M3 17H49"/></svg>}<CheckPhoneBilingualText text={heading} tone="assets"/></h2>;
  const amountNode=<div className="amount">{amount}</div>;
  const style={"--folds":paperFolds(number,Object.keys(paperTypes).indexOf(type)),clipPath:["parking","market","dining","florist","service","general"].includes(type)?cut:undefined} as CSSProperties;
  const adjustNote=["dividend","bond","fundReturn","maturity","trade"].includes(type);
  const memo=t.detail && <div className={adjustNote?"notes reference-note":bank?"notes":"memo"}>
    {adjustNote ? <span>记录说明</span> : <em>记录说明</em>}<CheckPhoneBilingualText text={t.detail} tone="assets"/>
  </div>;
  const footer=<div className={bank?"ref":"slipfoot"}>
    {t.historicalDay ? "回忆补记 · 已结算" : <>{/^\d+$/.test(number) && <TransactionBarcode number={number}/>}交易单号 {number}</>}
  </div>;
  if (type==="fuel") {
    const { heading, issuer } = resolveFuelReceiptHeading(slip,t.title);
    const detailFields = fuelDetailFields.filter(value);
    return <div className="ticket" style={style}>
      {issuer && <div className="fuel-machine-source">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M4 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M2 21h14M6 7h6v5H6zM14 11h2a2 2 0 0 1 2 2v4a2 2 0 0 0 4 0V9l-3-3"/></svg>
        <CheckPhoneBilingualText text={issuer} tone="assets"/>
      </div>}
      <h2 id={headingId}><CheckPhoneBilingualText text={heading} tone="assets"/></h2>
      <div className="fuel-machine-label">加油交易凭条</div>
      {detailFields.length>0 && <dl className="fuel-machine-details">
        {detailFields.map(field=><div key={field}><dt>{labels[field]}</dt><dd>{value(field)}</dd></div>)}
      </dl>}
      <div className="fuel-machine-total"><span>实付合计</span><strong>{amount}</strong></div>
      {rows(["method"])}{basic}{memo}{footer}
    </div>;
  }
  if (type==="parking") {
    const mixed=/茶饮|饮品|热饮|咖啡|餐饮|附带|及便民/.test(t.title+t.detail) || !!value("note");
    return <div className="ticket" style={style}>
      {title}<div className="parking-kind">{mixed?"停车及附加消费凭条":"停车收费凭条"}</div>
      <hr/>
      {value("place") && value("place")!==t.title && line("停车地点",value("place"))}
      {rows(["entered","exited","duration"])}
      {basic}{rows(["method","note"])}
      <div className="sum">{line("实付合计",amount)}</div>
      {memo}{footer}
    </div>;
  }
  if (type==="utility") {
    const provider=value("provider");
    const project=value("service");
    return <div className="ticket" style={style}>
      {title}
      <div className="bill-caption">缴费收据</div>
      <div className="bill-lines">
        {provider && provider!==t.title && line("收费单位",provider)}
        {project && project!==t.title && line("缴费项目",project)}
        {rows(["period"])}
        {basic}{rows(["method"])}
      </div>
      <div className="bill-total"><span>实缴金额</span><b>{amount}</b></div>
      {memo}{footer}
    </div>;
  }
  if (type==="fundReturn") {
    const details=fields.filter(key=>value(key)!==t.title);
    return <div className="ticket" style={style}>
      <div className="yield-head">
        <div className="caption">基金收益确认单</div>
        {title}{amountNode}
      </div>
      {details.length>0 && <div className="yield-details">{rows(details)}</div>}
      {basic}{memo}{footer}
    </div>;
  }
  const investment:Record<string,[string,string]>={
    fundReturn:["基金收益通知","到账金额"],
    maturity:["理财到期兑付","兑付合计"],trade:["证券交割单",t.amount<0?"买入扣款":"卖出入账"]
  };
  if (investment[type]) {
    const [name,total]=investment[type];
    const ledger=fields.length>0 && <div className="ledger">{rows(fields)}</div>;
    const settlement=<div className="settlement"><span>{total}</span>{amountNode}</div>;
    return <div className="ticket investment" style={style}>
      <div className="docname">{name}</div>{title}
      {basic}{ledger}{settlement}
      {memo}{footer}
    </div>;
  }
  return <div className="ticket" style={style}>
    {captions[type] && <div className="slip-kind">{captions[type]}</div>}
    {type==="florist" && <div className="scriptname">Fleur &amp; Stem</div>}
    {type==="dividend" ? <div className="intro"><div className="caption">{category} · 到账通知</div>{title}{amountNode}</div> : <>
      {title}
      {subtitle && <div className="receipt-subtitle">{subtitle}</div>}
      {bank ? <><div className="caption">{category} · 入账回单</div><div className="sumrow">入账合计{amountNode}</div></>
        : type==="repayment" ? <div className="amountbox">本次还款合计<b>{amount}</b></div>
        : type==="toll" ? <div className="slipdate">{category}　/　通行明细</div> : <div className="kicker">{category}</div>}
    </>}
    {(bank || type==="repayment") && basic}
    {type==="toll" ? <>
      <div className="stations">{cells(["entry","exit"])}</div>
      <div className="lanes">{cells(["vehicle","lane","method"])}</div>
    </> : type==="florist" ? <>
      {(value("method") || value("pickup") || value("orderNo")) && <div className="pickup">
        <div><small>{[value("method"),value("pickup") && "预约时间"].filter(Boolean).join(" · ")}</small><strong>{value("pickup")}</strong></div>
        {value("orderNo") && <div className="serial"><small>取花号</small><b>{value("orderNo")}</b></div>}
      </div>}
      {fields.some(k=>!["method","pickup","orderNo"].includes(k)) && <div className="sheet">{rows(["product","size","wrap","ribbon","card","note"])}</div>}
    </> : fields.length>0 && <div className={bank?"ledger":type==="retail"?"extra":"extra ordergrid"}>{rows(fields)}</div>}
    {!bank && !["repayment","retail","dining"].includes(type) && basic}
    {items && <><hr/><div className="items"><span>商品</span><span>数量</span><span>金额</span>
      {items.map((x,i)=><Fragment key={i}><span>{x.name}</span><span>{x.qty}</span><span>{formatCurrencyAmount(x.qty*x.unitPrice,currency)}</span></Fragment>)}
    </div>{line("合计 "+items.reduce((n,x)=>n+x.qty,0)+" 件","")}</>}
    {!bank && type!=="repayment" && type!=="florist" && <div className="sum">{line(sum,amount)}</div>}
    {["retail","dining"].includes(type) && basic}
    {memo}
    {type==="florist" && <div className="sum">{line(sum,amount)}</div>}
    {footer}
    {type==="market" && <div style={{textAlign:"center"}}>请保留小票，方便退换</div>}
  </div>;
}

// These are personal paper receipts, selected only by the verified chat-payment
// projection. The generic printed receipt stays available for all other ledger rows.
function ChatPaymentSlip({ payment, transaction, headingId, date, amount, number, accountName }: {
  payment: ChatPaymentReceiptProjection;
  transaction: WalletTransaction;
  headingId: string;
  date: Date;
  amount: string;
  number: string;
  accountName: string;
}) {
  const isPacket = payment.type === "red_packet";
  const sender = payment.sender;
  const recipient = payment.recipient || payment.groupName;
  const distinctGroup = payment.groupName && payment.groupName !== recipient ? payment.groupName : undefined;
  const validDate = !Number.isNaN(date.getTime());
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = transaction.historicalDay || (validDate ? [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join(".") : "");
  const time = !transaction.historicalDay && validDate ? [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(":") : "";
  const direction = transaction.amount === 0 ? "" : transaction.amount > 0 && !(transaction.credit && transaction.kind === "payment") ? "收入" : "支出";
  const row = (label: string, value: string, extraClass?: string) => <div className={styles.personalRow}>
    <span>{label}</span><span className={extraClass}>{value}</span>
  </div>;
  return <article className={styles.personalSlip + " " + (isPacket ? styles.packetSlip : styles.transferSlip)}>
    <div className={styles.personalBody}>
      <header className={styles.personalHeader}>
        <h2 id={headingId}>{isPacket ? "红包" : "转账"}</h2>
        {day && <span className={styles.personalDate}>{day}</span>}
      </header>
      {isPacket ? <div className={styles.packetLetter}>
        {recipient && <div className={styles.packetRecipient}>{recipient}，</div>}
        {payment.note && <div className={styles.packetNote}>{payment.note}</div>}
        {sender && <div className={styles.packetSignature}>{sender} 赠</div>}
      </div> : <>
        {(sender || recipient) && <div className={styles.transferParties}>
          {sender && recipient ? <>
            <span>{sender}</span><span className={styles.transferArrow}>→</span><span>{recipient}</span>
          </> : <span className={styles.singleParty}>{sender ? `来自 ${sender}` : `给 ${recipient}`}</span>}
        </div>}
        {payment.note && <div className={styles.transferNote}>{payment.note}</div>}
      </>}
      {distinctGroup && <div className={styles.personalGroup}>{distinctGroup}</div>}
      <div className={styles.personalAmountGroup}>
        <div className={styles.personalAmount}>{amount}</div>
        {(direction || payment.status) && <div className={styles.personalDirection}>{[direction, payment.status].filter(Boolean).join(" · ")}</div>}
      </div>
    </div>
    <footer className={styles.personalFooter}>
      {row(accountName, time, styles.personalTime)}
      {transaction.originalCurrency && transaction.originalAmount !== undefined && row("原币金额", formatCurrencyAmount(transaction.originalAmount, transaction.originalCurrency))}
      {transaction.exchangeRate !== undefined && row("参考汇率", transaction.exchangeRate.toFixed(4))}
      {row("交易单号", number, styles.personalNumber)}
    </footer>
  </article>;
}

export function WalletTransactionReceipt({ transaction, accountName, defaultCurrency, onClose, chatPayment }: Props) {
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
  const number = transaction.historicalDay ? transaction.id : transactionNumber(transaction.id, date);
  const currency = transaction.currency || defaultCurrency;
  const exchange = transaction.kind === "currency_exchange";
  const exchangeTotal = transaction.exchangeToCurrency && transaction.exchangeToAmount !== undefined
    ? formatCurrencyAmount(transaction.exchangeToAmount, transaction.exchangeToCurrency)
    : null;
  const absolute = formatCurrencyAmount(Math.abs(transaction.amount), currency);
  const creditCharge = transaction.credit && transaction.kind==="payment";
  const slip:Slip = exchange ? {type:"exchange"} : resolveSlip(transaction.receipt,transaction.title+" "+transaction.category,transaction.amount>0 && !creditCharge);
  const sign = transaction.amount === 0 ? "" : transaction.amount > 0 && !creditCharge ? "+" : "−";
  const amount = exchange && exchangeTotal ? `${absolute} → ${exchangeTotal}` : `${sign}${absolute}`;

  return (
    <div
      className={styles.backdrop+" wallet-slips"+(!chatPayment && ["toll","florist"].includes(slip.type)?" duo":"")}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section
        ref={paperRef}
        className={"paper "+(chatPayment ? styles.personalPaper : paperTypes[slip.type])}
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
        {chatPayment ? <ChatPaymentSlip payment={chatPayment} {...{transaction, headingId, date, amount, number, accountName}}/> : <PrintedSlip {...{slip, transaction, currency, number, accountName, headingId, amount}} time={transaction.historicalDay || (Number.isNaN(date.getTime())?"—":date.toLocaleString("zh-CN",{hour12:false}))}/>}
      </section>
    </div>
  );
}
