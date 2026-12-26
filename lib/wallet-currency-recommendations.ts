import {isWorldBookEntryActivated} from "./llm-prompt-assembler";
import {getChatDirectory,loadChatMessages} from "./chat-storage";
import {loadBindingConfig, loadWorldBooks, resolveBinding} from "./settings-storage";
import {customNameKey,isReservedWalletCurrencyName,normalizeWalletCustomDraft,type WalletCustomDraft} from "./wallet-custom-currency";

const paymentMethods = new Set(["现金","手机","手机银行","网银","银行卡","借记卡","信用卡","储蓄卡","充值卡","刷卡","支票","微信","支付宝","转账","二维码","账户余额"]);
const negative = /不再|不使用|不用|不以|禁用|停用|禁止|废弃|废止|不流通|不接受|并非|不是|不采用/;

/** Parse one active entry in isolation. Never attach units/rates from another entry. */
export function identifyWalletCurrencies(text:string): WalletCustomDraft[] {
  const found=new Map<string,WalletCustomDraft>(), conflicts=new Set<string>(), explicit=new Map<string,string>(); let targets:WalletCustomDraft[]=[];
  function assign<K extends "unit"|"side"|"digits"|"rate">(d:WalletCustomDraft, k:K,v:WalletCustomDraft[K]){
    const key=customNameKey(d.name), slot=key+":"+k;
    if(explicit.has(slot)&&explicit.get(slot)!==String(v))conflicts.add(key);
    explicit.set(slot,String(v));d[k]=v;
  }
  for (const clause of text.normalize("NFKC").split(/[。；;,，\n]/)) {
    if(negative.test(clause)){for(const [key,c] of found)if(clause.includes(c.name))conflicts.add(key);targets=[];continue;}
    const pair=clause.match(/(?:^|[^\d.])1\s*([\p{L}]{1,12})\s*(?:约|相当于)?(?:=|等于|兑换为|兑换|兑|折合)\s*([0-9]+(?:\.[0-9]+)?)\s*(?:人民币|元人民币|CNY)(?![A-Za-z])/iu);
    const quoted=pair ? [...found.values()].filter(c=>[c.name,c.unit].some(v=>customNameKey(v)===customNameKey(pair[1]))) : [];
    const inline=clause.match(/(?:使用|采用|以|用)\s*([\p{L}]{1,12}?)\s*(?:\(([^()\s]{1,12})\))?\s*(?:作为(?:唯一|本地|当地)?(?:通用|法定|主要|常用|流通)?货币|支付|结算|计价|交易)/u);
    const names=clause.match(/(?:货币名称|货币单位|通用货币|法定货币|货币|币种|钱币)\s*(?:统一|规定|设定)?\s*(?:[:=]|为|是|叫作|叫|使用)\s*([^,，。\s；;]{1,35})/u)?.[1]
      ||inline?.[1]
      ||clause.trim().match(/^([\p{L}]{1,12}?)(?:也是|是|为|作为)(?:这个世界的|本世界的|当地的?|本地的?)?(?:唯一)?(?:通用|法定|主要|常用|流通)?货币/u)?.[1]
      ||(quoted.length?undefined:pair?.[1]);
    // A standalone unit can be a conventional field, but must not reinterpret a
    // neighbouring paragraph's unrelated measurement as money.
    if(names){
      targets=[];
      for(const token of names.split(/[、和或与]/)) {
        const name=token.replace(/[「」“”"'《》]/g,"").trim();
        if(!name || name.length>12 || (isReservedWalletCurrencyName(name) || paymentMethods.has(name)) || !/^[\p{L}][\p{L}\p{N}·-]*$/u.test(name) || /(?:作为|进行|本地|货币|币种|结算|交易|付款|价格|支付|消费)/.test(name))continue;
        const key=customNameKey(name);
        let def=found.get(key);
        if(!def){def={name,unit:name,side:"after",digits:2,rate:null};found.set(key,def);}
        targets.push(def);
      }
    } else if(!/(?:符号|单位|数字[前后]|[前后][缀置]|小数|整数)/.test(clause)) {targets=[];}
    const metadataNames=[...found.values()].filter(c=>clause.trim().startsWith(c.name)&&/^(?:的)?(?:单位|符号|货币符号|显示符号|精度|保留|小数|无小数|数字前|数字后)/.test(clause.trim().slice(c.name.length)));
    if(metadataNames.length===1)targets=metadataNames;
    const symbol=inline?.[2]||clause.match(/(?:显示符号|货币符号|符号|单位)\s*[:=为]\s*([^,，、\s；;。]{1,12})/u)?.[1];
    for(const d of targets.length===1?targets:[]){
      if(symbol){assign(d,"unit",symbol);if(!explicit.has(customNameKey(d.name)+":side"))d.side=/^[^\p{L}\d]+$/u.test(symbol)?"before":"after";}
      if(/数字前|前置|前缀/.test(clause))assign(d,"side","before");
      if(/数字后|后置|后缀/.test(clause))assign(d,"side","after");
      if(/无小数|整数|不保留小数/.test(clause))assign(d,"digits",0);
      const digits=clause.match(/([012])\s*位小数/);if(digits)assign(d,"digits",Number(digits[1]) as 0|1|2);
    }
    if(pair){
      const d=quoted.length===1?quoted[0]:quoted.length===0?found.get(customNameKey(pair[1])):undefined, rate=Number(pair[2]);
      if(d && rate>=1e-8 && rate<=1e8)assign(d,"rate",rate);
      if(quoted.length>1)for(const c of quoted)conflicts.add(customNameKey(c.name));
    }
  }
  return [...found.values()].filter(d=>!conflicts.has(customNameKey(d.name))).map(normalizeWalletCustomDraft).filter((d):d is WalletCustomDraft=>d!==null);
}

/** Same applicable binding as the wallet's generation entry point. Never inspect
 * another role's books or messages, call a model, or change any account. */
export function suggestWalletCurrencies(ownerId?:string):WalletCustomDraft[]{
  const slot=resolveBinding(loadBindingConfig(),ownerId,ownerId?"checkphone":"chat");
  const ids=new Set(slot.worldBookIds ?? []);
  if(!ids.size)return [];
  const found=new Map<string,WalletCustomDraft>(), conflicts=new Set<string>();
  const task="钱包 资产 货币 币种 货币单位 记账 支付 结算 wallet assets currency";
  let ctx:string|undefined;
  const context=()=>{
    if(ctx===undefined){
      ctx=task;
      // The full generation assembler can initialize *other* apps. A settings
      // preview must stay read-only: use the role's existing private session cache only.
      const session=ownerId && getChatDirectory().sessions.find(s=>!s.isGroup && s.contactId===ownerId);
      if(session)ctx+="\n"+loadChatMessages(session.id,10).filter(m=>m.role==="user"||m.role==="assistant").map(m=>m.content).join("\n");
    }
    return ctx;
  };
  for(const book of loadWorldBooks()){
    if(!ids.has(book.id))continue;
    for(const entry of book.entries||[]){
      if(entry.disable || (!entry.constant && !isWorldBookEntryActivated(entry,context())))continue;
      for(const c of identifyWalletCurrencies(entry.content)){
        const key=customNameKey(c.name);
        const previous=found.get(key);
        if(previous && (previous.unit!==c.unit || previous.side!==c.side || previous.digits!==c.digits || previous.rate!==c.rate))conflicts.add(key);
        else if(!previous)found.set(key,c);
      }
    }
  }
  return [...found.values()].filter(d=>!conflicts.has(customNameKey(d.name)));
}
