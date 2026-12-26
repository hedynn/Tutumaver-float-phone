"use client";

import "@/styles/wallet-slips.css";
import { balancedItems, fuelDetailFields, getReceiptMasthead, resolveFuelReceiptHeading, resolveSlip, slipFields, type Slip } from "@/lib/wallet-slip";
import { Fragment, type CSSProperties, type ReactNode, useEffect, useId, useRef } from "react";
import { CheckPhoneBilingualText } from "@/components/checkphone/checkphone-bilingual-text";
import { splitBilingualText } from "@/lib/bilingual-text";
import { formatCurrencyAmount } from "@/lib/wallet-storage";
import { formatWalletCustomAmount, type WalletCustomEntry, type WalletCustomAccount } from "@/lib/wallet-custom-currency";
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
  const sum=type==="general"?"交易金额":type==="toll"?"实付金额":type==="florist" && /尾款/.test(t.title+t.detail)?"尾款合计":"实付合计";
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
  if (type==="exchange") {
    const to=t.exchangeToCurrency && t.exchangeToAmount!==undefined
      ? formatCurrencyAmount(t.exchangeToAmount,t.exchangeToCurrency) : null;
    return <div className="ticket" style={style}>
      {title}{basic}
      {to ? <div className="exchange-pair">
        <div>换出<b>{formatCurrencyAmount(Math.abs(t.amount),currency)}</b></div>
        <div>换入<b>{to}</b></div>
      </div> : <div className="sum">{line("兑换金额",amount)}</div>}
      {memo}{footer}
    </div>;
  }
  if (type==="fuel" || type==="service" || type==="general") {
    const fuel=type==="fuel" ? resolveFuelReceiptHeading(slip,t.title) : undefined;
    const laundry=type==="service" && /洗护|洗衣|干洗|送洗/.test(t.title+category);
    const locker=type==="general" && /寄存|储物柜/.test(t.title+category);
    const icon=fuel ? "M3 23h17M6 23V4h12v19M9 7h6v6H9zM18 14h2q3 0 3 3v2q0 4 3 3t1-6V9l-5-5M27 10h-3V6"
      : laundry ? "M13 6a3 3 0 1 1 4.5 2.6Q16 9.4 16 11v1L3 20q-2 2 1 2h24q3 0 1-2l-13-8"
      : locker ? "M12 7V4q0-1 1-1h6q1 0 1 1v3M6 7h20q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V10q0-3 3-3M10 7v16M22 7v16"
      : "M6 2h20v22l-5-3-5 3-5-3-5 3zM11 9h10m-10 5h7";
    const project=value("project");
    const details=fuel ? fuelDetailFields.filter(value) : [];
    return <div className="ticket" style={style}>
      <div className="shopmark" aria-hidden="true"><svg viewBox="0 0 32 26" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={icon}/></svg></div>
      {fuel?.issuer && <div className="issuer"><CheckPhoneBilingualText text={fuel.issuer} tone="assets"/></div>}
      {fuel ? <h2 id={headingId}><CheckPhoneBilingualText text={fuel.heading} tone="assets"/></h2> : title}
      {type==="service" && (value("orderNo")||value("pickup")) &&
        <div className="claim">{cells(["orderNo","pickup"])}</div>}
      {details.length>0 && <div className="extra">{rows(details)}</div>}
      {project && project!==heading && <div className={type==="general"?"extra":undefined}>
        {line(laundry?"送洗衣物":locker?"柜型":labels.project,project)}
      </div>}
      {rows(["method"])}{basic}
      <div className="sum">{line(sum,amount)}</div>
      {memo}{footer}
    </div>;
  }
  if (type==="parking") {
    const mixed=/茶饮|饮品|热饮|咖啡|餐饮|附带|及便民/.test(t.title+t.detail) || !!value("note");
    return <div className="ticket" style={style}>
      {title}<div className="parking-kind">{mixed?"合并付款凭条":"停车收费凭条"}</div>
      <hr/>
      {value("place") && value("place")!==t.title && line("停车地点",value("place"))}
      {rows(["entered","exited","duration","exit","note"])}
      {["entered","exited","duration","exit"].some(value) && <hr/>}
      {basic}{rows(["method"])}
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
  if (type==="maturity" || type==="trade") {
    const trade=type==="trade";
    const buy=t.amount<0 || (t.credit && t.kind==="payment");
    const total=trade ? (buy?"实际扣款":"实际到账") : "兑付合计";
    const product=value("product");
    const eventTitle=trade ? /^(证券|股票)?(买入|卖出)?(交割单?|成交)?$/ : /^(理财)?到期(兑付|赎回)?$/;
    const showTitle=heading && !eventTitle.test(heading) && heading!==product &&
      !(product && heading.includes(product) && eventTitle.test(heading.replace(product,"").trim()));
    return <div className="ticket investment" style={style}>
      {trade ? <h2 id={headingId} className="docname">证券交割单<span>{buy?"买入":"卖出"}</span></h2>
        : <h2 id={headingId}>理财到期兑付</h2>}
      {basic}
      {(fields.length>0 || showTitle) && <div className="ledger">
        {showTitle && <div className="line"><span>{product?"交易摘要":labels.product}</span><CheckPhoneBilingualText text={heading} tone="assets"/></div>}
        {rows(fields)}
      </div>}
      <div className="settlement"><span>{total}</span>{amountNode}</div>
      {memo}{footer}
    </div>;
  }
  if (type==="income" && /报销/.test(t.title+category)) {
    const travel=/差旅|出差/.test(t.title+category+t.detail);
    const project=splitBilingualText(heading) ? heading : heading.replace(/报销(单|到账|入账)?$/,"").replace(/^差旅(?=.+)/,"");
    return <div className="ticket expense" style={style}>
      <h2 id={headingId}>{travel?"差旅报销单":"费用报销单"}</h2>
      <div className="book">
        {project && project!=="差旅" && <div className="line"><span>报销项目</span><CheckPhoneBilingualText text={project} tone="assets"/></div>}
        {value("from") && line("付款部门",value("from"))}
        {rows(["method"])}{basic}
      </div>
      <div className="net"><span>实收金额</span>{amountNode}</div>
      {memo}{footer}
    </div>;
  }
  if (bank) {
    const dividend=type==="dividend";
    const caption=value("strategy") || value("product") || category;
    const details=fields.filter(k=>value(k)!==heading && !(dividend && value(k)===caption));
    return <div className="ticket" style={style}>
      {dividend ? <div className="intro">{caption!==heading && <div className="caption">{caption}</div>}{title}{amountNode}</div>
        : <>{title}<div className="sumrow">{type==="income"?"入账合计":"实收利息"}{amountNode}</div></>}
      {basic}
      {details.length>0 && <div className="ledger">{rows(details)}</div>}
      {memo}{footer}
    </div>;
  }
  return <div className="ticket" style={style}>
    {type==="florist" && <div className="scriptname">Fleur &amp; Stem</div>}
    {title}
    {subtitle && <div className="receipt-subtitle">{subtitle}</div>}
    {type==="repayment" ? <><div className="amountbox">本次还款合计<b>{amount}</b></div>{basic}</>
      : type!=="toll" && type!=="florist" && <div className="kicker">{category}</div>}
    {type==="toll" ? <>
      <div className="stations">{cells(["entry","exit"])}</div>
      <div className="lanes">{cells(["vehicle","lane","method"])}</div>
    </> : type==="florist" ? <>
      {(value("method") || value("pickup") || value("orderNo")) && <div className="pickup">
        <div><small>{[value("method"),value("pickup") && "预约时间"].filter(Boolean).join(" · ")}</small><strong>{value("pickup")}</strong></div>
        {value("orderNo") && <div className="serial"><small>取花号</small><b>{value("orderNo")}</b></div>}
      </div>}
      {fields.some(k=>!["method","pickup","orderNo"].includes(k)) && <div className="sheet">{rows(["product","size","wrap","ribbon","card","note"])}</div>}
    </> : fields.length>0 && <div className={type==="retail"?"extra":"extra ordergrid"}>{rows(fields)}</div>}
    {!["repayment","retail","dining"].includes(type) && basic}
    {items && <><hr/><div className="items"><span>商品</span><span>数量</span><span>金额</span>
      {items.map((x,i)=><Fragment key={i}><span>{x.name}</span><span>{x.qty}</span><span>{formatCurrencyAmount(x.qty*x.unitPrice,currency)}</span></Fragment>)}
    </div>{line("合计 "+items.reduce((n,x)=>n+x.qty,0)+" 件","")}</>}
    {type!=="repayment" && type!=="florist" && <div className="sum">{line(sum,amount)}</div>}
    {["retail","dining"].includes(type) && basic}
    {memo}
    {type==="florist" && <div className="sum">{line(sum,amount)}</div>}
    {footer}
    {type==="market" && <div style={{textAlign:"center"}}>请保留小票，方便退换</div>}
  </div>;
}

// Generated allowances share the paper only. No chat lookup, payment status or action.
function isAllowance(t: WalletTransaction) {
  return t.source === "generated" && t.kind === "transfer_in" && t.amount > 0 &&
    t.category?.trim() === "零花钱" && !t.relatedMessageId && !t.relatedOrderId &&
    !t.historicalDay && !t.credit && (!t.receipt || t.receipt.type === "income");
}

function PersonalSlip({ payment, transaction, headingId, date, amount, number, accountName }: {
  payment?: ChatPaymentReceiptProjection;
  transaction: Pick<WalletTransaction, "amount" | "historicalDay" | "category" | "detail" | "title" | "receipt" | "originalCurrency" | "originalAmount" | "exchangeRate">;
  headingId: string;
  date: Date;
  amount: string;
  number: string;
  accountName: string;
}) {
  // Preserve the wallet formatter's currency, precision and sign.
  const parts = /^([^0-9]*)([0-9,]+)(.*)$/.exec(amount);
  const isPacket = payment?.type === "red_packet";
  const sender = payment?.sender;
  const recipient = payment?.recipient || payment?.groupName;
  const distinctGroup = payment?.groupName && payment.groupName !== recipient ? payment.groupName : undefined;
  const note = payment ? payment.note : transaction.detail;
  const source = !payment && typeof transaction.receipt?.from === "string" ? transaction.receipt.from : "";
  const method = !payment && typeof transaction.receipt?.method === "string" ? transaction.receipt.method : "";
  const validDate = !Number.isNaN(date.getTime());
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = transaction.historicalDay || (validDate ? [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join(".") : "");
  const time = !transaction.historicalDay && validDate ? [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(":") : "";
  const row = (label: string, value: string, extraClass?: string) => <div className={styles.personalRow}>
    <span>{label}</span><span className={extraClass}>{value}</span>
  </div>;
  return <article className={styles.personalSlip+" "+(isPacket?styles.packetSlip:styles.transferSlip)}>
    <div className={styles.personalBody}>
      <header className={styles.personalHeader}>
        <h2 id={headingId}>{isPacket?"红包":"转账"}</h2>
        {day && <span className={styles.personalDate}>{day}</span>}
      </header>
      <div className={styles.personalLetter}>
        {recipient && <div className={styles.recipient}>给{recipient}，</div>}
        {!payment && transaction.category && <div className={styles.personalCategory}>{transaction.category}</div>}
        {note && <div className={styles.personalNote}>{payment ? note : <CheckPhoneBilingualText text={note} tone="assets"/>}</div>}
        {(!payment && transaction.title!==note && transaction.title!==transaction.category || sender || distinctGroup) &&
          <div className={styles.personalSignoff}>
            {!payment && transaction.title!==note && transaction.title!==transaction.category &&
              <div className={styles.signature}><CheckPhoneBilingualText text={transaction.title} tone="assets"/></div>}
            {sender && <div className={styles.signature}>{sender}</div>}
            {distinctGroup && <div className={styles.personalGroup}>{distinctGroup}</div>}
          </div>}
      </div>
    </div>
    <footer className={styles.personalFooter}>
      <div className={styles.personalAmount}>
        {parts ? <><span>{parts[1]}</span>{parts[2]}{parts[3] && <small>{parts[3]}</small>}</> : amount}
      </div>
      {payment?.status && <div className={styles.personalStatus}>{payment.status}</div>}
      {time && row("时间",time)}
      {source && source!==transaction.title && row("收入来源",source)}
      {method && row("入账方式",method)}
      {row(transaction.amount>0?"收款账户":"来自账户",accountName)}
      {transaction.originalCurrency && transaction.originalAmount !== undefined && row("原币金额", formatCurrencyAmount(transaction.originalAmount, transaction.originalCurrency))}
      {transaction.exchangeRate !== undefined && row("参考汇率", transaction.exchangeRate.toFixed(4))}
      {row("交易单号", number, styles.personalNumber)}
    </footer>
  </article>;
}

function ReceiptDialog({ headingId, onClose, paperClass, duo = false, children }: { headingId: string; onClose: () => void; paperClass: string; duo?: boolean; children: ReactNode }) {
  const paperRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const opener = document.activeElement;
    paperRef.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div className={styles.backdrop+" wallet-slips"+(duo?" duo":"")} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={paperRef} className={"paper "+paperClass} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={headingId} onKeyDown={event => {
        if (event.key === "Escape") { event.stopPropagation(); onClose(); }
        if (event.key !== "Tab") return;
        const focusable = event.currentTarget.querySelectorAll<HTMLElement>("button, [tabindex='0']");
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (event.target === event.currentTarget || (event.shiftKey ? event.target === first : event.target === last)) {
          event.preventDefault(); (event.shiftKey ? last : first)?.focus();
        }
      }}>{children}</section>
    </div>
  );
}

export function WalletTransactionReceipt({ transaction, accountName, defaultCurrency, onClose, chatPayment }: Props) {
  const headingId = useId();
  const date = new Date(transaction.createdAt);
  const number = transaction.historicalDay ? transaction.id : transactionNumber(transaction.id, date);
  const currency = transaction.currency || defaultCurrency;
  const personal = !!chatPayment || isAllowance(transaction);
  const exchange = transaction.kind === "currency_exchange";
  const absolute = formatCurrencyAmount(Math.abs(transaction.amount), currency);
  const creditCharge = transaction.credit && transaction.kind==="payment";
  const slip:Slip = exchange ? {type:"exchange"} : resolveSlip(transaction.receipt,transaction.title+" "+transaction.category,transaction.amount>0 && !creditCharge);
  const sign = transaction.amount === 0 ? "" : transaction.amount > 0 && !creditCharge ? "+" : "−";
  const amount = `${sign}${absolute}`;

  return <ReceiptDialog headingId={headingId} onClose={onClose} paperClass={personal ? styles.personalPaper : paperTypes[slip.type]} duo={!personal && ["toll","florist"].includes(slip.type)}>
    {personal ? <PersonalSlip payment={chatPayment} {...{transaction, headingId, date, amount, number, accountName}}/> : <PrintedSlip {...{slip, transaction, currency, number, accountName, headingId, amount}} time={transaction.historicalDay || (Number.isNaN(date.getTime())?"—":date.toLocaleString("zh-CN",{hour12:false}))}/>}
  </ReceiptDialog>;
}

/** Render a proven custom chat ledger row without creating a synthetic fiat transaction. */
export function WalletCustomEntryReceipt({ entry, account, onClose }: { entry: WalletCustomEntry; account: WalletCustomAccount; onClose: () => void }) {
  const headingId = useId();
  const metadata = entry.chat;
  const money = metadata?.money || account;
  const date = new Date(entry.createdAt);
  const number = entry.historicalDay ? entry.id : transactionNumber(entry.id, date);
  const amount = (entry.amountMinor > 0 ? "+" : "−") + formatWalletCustomAmount(money, Math.abs(entry.amountMinor));
  // Only use chat styling when an actual ledger reference records its media kind and denomination.
  if (metadata?.money && metadata.mediaType) {
    const awardCount = metadata.groupAwards?.length || 0;
    const groupStatus = metadata.money.groupId && metadata.action === "send"
      ? metadata.groupReturned ? (awardCount ? "余额已退回" : "已退回")
        : awardCount === (metadata.money.groupCount || 1) ? "已领取"
        : awardCount ? "部分领取" : "已发出"
      : undefined;
    const payment: ChatPaymentReceiptProjection = {
      type: metadata.mediaType, sender: metadata.payerName, recipient: metadata.recipientName, note: metadata.note,
      status: groupStatus || (metadata.action === "refund" ? "已退回" : metadata.action === "claim" ? (metadata.mediaType === "red_packet" ? "已领取" : "已收款") : "已支出"),
    };
    const display = { amount: entry.amountMinor, title: entry.title || "", category: entry.category || "", detail: entry.note };
    return <ReceiptDialog headingId={headingId} onClose={onClose} paperClass={styles.personalPaper}>
      <PersonalSlip payment={payment} transaction={display} headingId={headingId} date={date} amount={amount} number={number} accountName={money.name}/>
    </ReceiptDialog>;
  }
  const title = entry.title || (entry.amountMinor > 0 ? "收入记录" : "支出记录");
  const receipt = entry.receipt;
  const fields = receipt ? Object.entries(slipFields[receipt.type] || {}).filter(([key]) => typeof receipt[key] === "string" && !!String(receipt[key]).trim()) : [];
  const time = entry.historicalDay || (Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-CN", {hour12:false}));
  const row = (label:string, value:string) => <div className="line"><span>{label}</span><span>{value}</span></div>;
  return <ReceiptDialog headingId={headingId} onClose={onClose} paperClass="general">
    <article className="ticket"><h2 id={headingId}>{title}</h2>
      {entry.category && row("分类", entry.category)}{row("交易时间",time)}{row("关联账户",account.name)}
      {fields.map(([key,label]) => <Fragment key={key}>{row(label, String(receipt?.[key]))}</Fragment>)}
      {entry.note && <p className={styles.customEntryNote}>{entry.note}</p>}
      {entry.detail && entry.detail !== entry.note && <p className={styles.customEntryNote}>{entry.detail}</p>}
      <div className="sum">{row("交易金额",amount)}</div>
      {row("交易单号", number)}
    </article>
  </ReceiptDialog>;
}
