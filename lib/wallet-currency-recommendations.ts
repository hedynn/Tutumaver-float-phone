import {loadBindingConfig, loadWorldBooks, resolveBinding} from "./settings-storage";
import {customNameKey,isReservedWalletCurrencyName,normalizeWalletCustomDraft,type WalletCustomDraft} from "./wallet-custom-currency";

const paymentMethods = new Set(["现金","手机","手机银行","网银","银行卡","借记卡","信用卡","储蓄卡","充值卡","刷卡","支票","微信","支付宝","转账","二维码","账户余额","以物易物","实物","电子支付","数字支付","cash","credit card","debit card","bank transfer","paypal","alipay","wechat pay"]);
const ordinaryMoney = /^(?:现代|通用|法定|常用|国际|本国|本地|当地|官方|指定|统一|唯一)?(?:货币|币种|钱币|金钱|资金|现钱|标准货币|虚拟币|虚拟货币|数字货币|电子货币|加密货币|实际货币|真实货币|人民币|美元|日元|韩元|欧元|港元|台币|澳元|英镑|元|块|yuan|dollars?|euros?|yen|won|renminbi|rmb|pounds?|money|currency|coins?)$/iu;
const negative = /不再|不使用|不用|不以|禁用|停用|禁止|废弃|废止|淘汰|不流通|不接受|并非|不是|不采用|不可作为|不能作为|不可使用|不能使用|不允许使用|无法使用|不能流通|不可流通|not (?:used|accepted)|obsolete|abolished|discontinued/i;

function legalName(value:string) {
  const name=value.replace(/[「」『』“”"'《》【】\[\]]/g,"").trim();
  return !!name && name.length<=24 && !isReservedWalletCurrencyName(name) && !paymentMethods.has(customNameKey(name)) &&
    !ordinaryMoney.test(name) && /^[\p{L}][\p{L}\p{N}· -]*$/u.test(name) &&
    !/(?:作为|进行|本地|币种|结算|交易|付款|价格|支付|消费|根据|通常|主要|流通|当地|国家|具体|可以|没有|采用|使用)/.test(name);
}

function denominationToken(value:string):{name:string;unit?:string}|null {
  const token=value.trim().replace(/^[-*#\s]+/,"").replace(/[：:]$/,"").trim();
  const wrapped=token.match(/^(.+?)\s*\(([^()]{1,16})\)$/u);
  const name=(wrapped?.[1]||token).replace(/[「」『』“”"'《》【】\[\]]/g,"").trim();
  const unit=wrapped?.[2].replace(/^(?:简称|符号|单位|symbol|unit)\s*[:=]\s*/i,"").trim();
  if(!legalName(name))return null;
  if(unit&&!/^[\p{L}\p{N}\p{S}·. -]{1,12}$/u.test(unit))return {name};
  return {name,...(unit?{unit}:{})};
}

/** Denials apply to a denomination itself, never a note/card/series or a
 * particular payment use. Evaluate after all declarations, regardless of order. */
function deniesCurrency(clause:string,name:string):boolean {
  const escaped=name.replace(/[.*+?^\${}()|[\]\\]/g,"\\$&");
  const subject=`[「『“"]?${escaped}[」』”"]?`;
  const lead="(?:本世界|全国|本国|本地|当前|现今|如今)?\\s*";
  return new RegExp(`^${subject}\\s*(?:目前|当前|现今|如今)?(?:现已|已经|已|现|正式)?(?:被)?(?:废止|废弃|停用|淘汰|不再流通|不流通|不再使用|(?:不再是|不是|并非)(?:官方|法定|通用|流通)?货币|(?:不可|不能)作为(?:官方|法定|通用|流通)?货币|不可使用|不能使用|不允许使用|无法使用|不能流通|不可流通)(?:使用|了)?$`,"iu").test(clause)
    || new RegExp(`^${lead}(?:禁止使用|禁用|废止|停用|不再使用|不采用|不使用|不再接受|不接受|不再流通|不用|不以|不可使用|不能使用|不允许使用|无法使用|不能流通|不可流通)\\s*${subject}(?:作为(?:法定|通用|官方)?货币|支付|结算|交易|流通)?$`,"iu").test(clause)
    || new RegExp(`^${subject}\\s*(?:is |are )?(?:obsolete|abolished|discontinued|not used|not accepted)$`,"iu").test(clause);
}
/** Parse one enabled, actually bound entry in isolation. Only explicit currency
 * declarations are recognized; a price mention or a payment method isn't a new
 * currency. A name, its unit, and its quoted rate never come from different entries. */
function parseCurrencyEvidence(text:string):{drafts:WalletCustomDraft[];hasConflicts:boolean;denials:string[];conflictNames:string[];unsupportedPrecisionNames:string[]} {
  const found=new Map<string,WalletCustomDraft>(), conflicts=new Set<string>(), unsupportedPrecision=new Set<string>(), explicit=new Map<string,string>();
  let targets:WalletCustomDraft[]=[];
  function assign<K extends "unit"|"side"|"digits"|"rate">(d:WalletCustomDraft,k:K,v:WalletCustomDraft[K]){
    const key=customNameKey(d.name),slot=key+":"+k;
    if(explicit.has(slot)&&explicit.get(slot)!==String(v))conflicts.add(key);
    explicit.set(slot,String(v));d[k]=v;
  }
  function add(name:string,unit?:string) {
    const key=customNameKey(name);
    let d=found.get(key);
    if(!d){d={name,unit:name,side:"after",digits:2,rate:null};found.set(key,d);}
    if(unit){
      assign(d,"unit",unit);
      if(!explicit.has(key+":side"))d.side=/^[^\p{L}\d]+$/u.test(unit)?"before":"after";
    }
    return d;
  }
  // Keep decimal points, but treat Chinese sentence separators, semicolons and
  // line breaks as metadata/declaration boundaries.
  const clauses=text.normalize("NFKC").split(/[。；;，,\n]|(?<!\d)\.(?!\d)/u);
  const denied:string[]=[];
  for(const rawClause of clauses){
    const clause=rawClause.replace(/^\s*(?:[#*·-]+\s*|\d+[、.)]\s*)/u,"").trim();
    if(!clause)continue;
    if(negative.test(clause)){
      denied.push(clause);
      targets=[];continue;
    }
    const pair=clause.match(/(?:^|[^\d.])1\s*([\p{L}][\p{L}\p{N}· -]{0,23}?)\s*(?:大约|约|相当于)?(?:=|等于|兑换为|兑换|兑|折合)\s*([0-9]+(?:\.[0-9]+)?)\s*(?:人民币|元人民币|CNY)(?![A-Za-z\d])/iu);
    const pairName=pair?.[1].trim();
    const quoted=pairName?[...found.values()].filter(c=>[c.name,c.unit].some(v=>customNameKey(v)===customNameKey(pairName))):[];
    const inline=clause.match(/(?:使用|采用|以|用)\s*([「『“"]?[\p{L}][\p{L}\p{N}· -]{0,23}?[」』”"]?\s*(?:\([^()]{1,16}\))?)\s*(?:作为(?:唯一|本地|当地)?(?:通用|法定|主要|常用|流通)?货币|为(?:货币单位|计价单位|结算单位|主币|法定货币|通用货币|单位)|支付|结算|计价|标价|交易)/u);
    const currencyUnitMetadata=found.size>0 && /^(?:货币单位|currency unit)\s*[:=为是]/i.test(clause);
    const declaration=(!currencyUnitMetadata?clause.match(/(?:流通货币名称|货币名称|货币体系|货币种类|货币制度|币制|货币单位|通用货币|法定货币|官方货币|结算币种|结算货币|计价货币|通行货币|流通货币|本位币|货币|币种|钱币)\s*(?:统一|规定|设定|主要)?\s*(?:[:=]|分为|包括|共有|为|是|叫作|叫做|称为|叫|使用|采用)\s*(.{1,65})$/u)?.[1]:undefined)
      ||inline?.[1]
      ||clause.match(/^([「『“"]?[\p{L}][\p{L}\p{N}· -]{0,23}?[」』”"]?(?:\([^()]{1,16}\))?)(?:也是|是|为|作为)(?:这个世界的|本世界的|当地的?|本地的?|本国的|国家的)?(?:唯一)?(?:通用|法定|主要|常用|流通|官方)?货币(?:之一)?$/u)?.[1]
      ||clause.match(/^(?:official\s+|local\s+|common\s+|primary\s+)?currency(?:\s+name|\s+unit)?\s*(?:[:=]|is\s+called\s+|is\s+)\s*([\p{L}][\p{L}\p{N}· -]{0,30}(?:\([^()]{1,16}\))?)$/iu)?.[1]
      ||(quoted.length?undefined:pairName);
    if(declaration){
      targets=[];
      const cleaned=declaration.replace(/^(?:[「『“"']|\s)*(?:一种叫做|一种名为|名为|叫作|叫做)/,"").replace(/(?:作为|用于|用来)(?:日常)?(?:货币|结算|计价|支付|交易)$/,"").trim();
      // Chinese separators surrounded by names/quotes. Do not split English
      // multi-word names or Chinese words such as 和平币 on the character 和.
      const tokens=cleaned.split(/、|\s+和\s+|\s+与\s+|\s+或\s+|\s+and\s+/iu)
        .flatMap(token=>token.split(/(?<=[币银金石两券点镑晶票钱贝元铢])(?:和|与|或)(?=[\p{L}]{1,12}[币银金石两券点镑晶票钱贝元铢](?:$|[和与或]))/u));
      for(const token of tokens){
        const d=denominationToken(token);
        if(d)targets.push(add(d.name,d.unit));
      }
    }else if(!/(?:符号|单位|简称|数字[前后]|[前后][缀置]|小数|整数|精度|symbol|unit|decimal|prefix|suffix)/i.test(clause)){targets=[];}
    const metadataNames=[...found.values()].filter(c=>clause.startsWith(c.name)&&/^(?:的)?(?:单位|符号|简称|货币符号|显示符号|精度|保留|小数|无小数|数字前|数字后)/.test(clause.slice(c.name.length)));
    if(metadataNames.length===1)targets=metadataNames;
    const symbol=clause.match(/(?:显示符号|货币符号|符号|简称|单位|symbol|unit)\s*(?:[:=]|为|是|用)\s*[「『“"]?([^,、\s;。」』”"]{1,12})/iu)?.[1];
    for(const d of targets.length===1?targets:[]){
      // The declaration "货币单位：白银（两）" already specifies the
      // parenthesized unit. Avoid treating the whole denomination as a later unit.
      if(symbol && (!declaration||!!metadataNames.length) && (currencyUnitMetadata||!/^(?:货币名称|货币单位|币种|currency unit)/i.test(clause))) {
        assign(d,"unit",symbol);if(!explicit.has(customNameKey(d.name)+":side"))d.side=/^[^\p{L}\d]+$/u.test(symbol)?"before":"after";
      }
      if(/数字前|前置|前缀|prefix/i.test(clause))assign(d,"side","before");
      if(/数字后|后置|后缀|suffix/i.test(clause))assign(d,"side","after");
      if(/无小数|仅整数|整数|不保留小数|no decimals?/i.test(clause))assign(d,"digits",0);
      const digitWord="[0-9]+|[零〇一二两三四五六七八九十百]+";
      const precision=clause.match(new RegExp(`(${digitWord})\\s*(?:位小数|decimal places?)`,"i"))?.[1]
        ||clause.match(new RegExp(`(?:小数位数?|保留小数位数?|decimal places?|精度)\\s*[:=为是]\\s*(${digitWord})`,"i"))?.[1]
        ||clause.match(new RegExp(`小数点后\\s*(${digitWord})\\s*位`))?.[1];
      if(precision!==undefined){
        const named:Record<string,number>={"零":0,"〇":0,"一":1,"二":2,"两":2};
        const digits=Object.hasOwn(named,precision)?named[precision]:Number(precision);
        // Unrepresentable explicit precision is an ambiguity, never silently
        // rounded to the two-decimal default.
        if(digits===0||digits===1||digits===2)assign(d,"digits",digits);
        else unsupportedPrecision.add(customNameKey(d.name));
      }
    }
    if(pair&&pairName){
      const d=quoted.length===1?quoted[0]:quoted.length===0?found.get(customNameKey(pairName)):undefined,rate=Number(pair[2]);
      if(d&&rate>=1e-8&&rate<=1e8)assign(d,"rate",rate);
      if(quoted.length>1)for(const c of quoted)conflicts.add(customNameKey(c.name));
    }
  }
  const drafts=[...found.values()].filter(d=>!conflicts.has(customNameKey(d.name))&&!unsupportedPrecision.has(customNameKey(d.name))&&!denied.some(s=>deniesCurrency(s,d.name))).map(normalizeWalletCustomDraft).filter((d):d is WalletCustomDraft=>d!==null);
  return {drafts,hasConflicts:conflicts.size>0,denials:denied,conflictNames:[...conflicts],unsupportedPrecisionNames:[...unsupportedPrecision]};
}
export function identifyWalletCurrencies(text:string):WalletCustomDraft[]{return parseCurrencyEvidence(text).drafts;}

export type WalletCurrencySuggestion = WalletCustomDraft & {sourceLabel:string;sourceBooks:string[]};
export type WalletCurrencySuggestions = {suggestions:WalletCurrencySuggestion[];boundBookCount:number;hasConflicts:boolean;hasUnsupportedPrecision:boolean};

/** Settings recommendations preview explicit world definitions from enabled
 * entries of the effective bindings, not a simulated conversation activation.
 * The selected currency applies to chat + assets for a role; for a user wallet
 * only its current/global Chat binding is relevant. Do NOT read chat history,
 * roll probability, change generation activation, or mutate finance. */
export function getWalletCurrencySuggestions(ownerId?:string):WalletCurrencySuggestions {
  const config=loadBindingConfig(), appIds=ownerId?["chat","checkphone"]:["chat"];
  const scopes=new Map<string,Set<string>>();
  for(const appId of appIds){
    for(const id of resolveBinding(config,ownerId,appId).worldBookIds??[]){
      if(!scopes.has(id))scopes.set(id,new Set());
      scopes.get(id)!.add(appId==="chat"?"聊天":"查手机");
    }
  }
  if(!scopes.size)return {suggestions:[],boundBookCount:0,hasConflicts:false,hasUnsupportedPrecision:false};
  const found=new Map<string,WalletCurrencySuggestion>(),conflicts=new Set<string>(),unsupportedPrecision=new Set<string>();
  const books=loadWorldBooks().filter(b=>scopes.has(b.id));
  const denials:string[]=[];let entryConflicts=false;
  for(const book of books){
    const sourceLabel=[...scopes.get(book.id)!].join("/")+" · "+(book.name?.trim()||"未命名世界书");
    for(const entry of book.entries||[]){
      if(!entry || typeof entry.content!=="string" || entry.disable || (entry.useProbability&&typeof entry.probability==="number"&&entry.probability<=0))continue;
      const explicitHeading=[entry.comment,entry.key].some(label=>typeof label==="string"&&/^(?:世界|本国|本地|通用|法定|官方|流通)?(?:货币名称|货币单位|货币体系|货币|币制|币种)$|^(?:currency|currency name|currency unit)$/i.test(label.trim()));
      const content=entry.content.trim();
      // A worldbook entry explicitly titled "货币名称" can itself be the
      // field label. Accept a short denomination/counting-unit list, not an
      // arbitrary paragraph or activation keyword as a currency definition.
      const bareList=explicitHeading&&content.length<=65&&content.split(/、/).every(part=>{
        const d=denominationToken(part.trim());
        return d && /(?:币|银|镑|点|石|晶|两|券|票|贝|钱|元|金|铢|credit(s)?|coin(s)?|token(s)?)$/iu.test(d.name);
      });
      const evidence=parseCurrencyEvidence(bareList?"货币："+content:content);
      denials.push(...evidence.denials);entryConflicts ||= evidence.hasConflicts;
      for(const key of evidence.conflictNames)conflicts.add(key);
      for(const key of evidence.unsupportedPrecisionNames)unsupportedPrecision.add(key);
      for(const c of evidence.drafts){
        const key=customNameKey(c.name),previous=found.get(key);
        if(previous&&(previous.unit!==c.unit||previous.side!==c.side||previous.digits!==c.digits||previous.rate!==c.rate))conflicts.add(key);
        else if(previous){
          if(!previous.sourceBooks.includes(sourceLabel)){
            previous.sourceBooks.push(sourceLabel);
            previous.sourceLabel=previous.sourceBooks.join("；");
          }
        }else found.set(key,{...c,sourceLabel,sourceBooks:[sourceLabel]});
      }
    }
  }
  for(const [key,c] of found)if(denials.some(s=>deniesCurrency(s,c.name)))conflicts.add(key);
  return {suggestions:[...found.values()].filter(d=>!conflicts.has(customNameKey(d.name))&&!unsupportedPrecision.has(customNameKey(d.name))),boundBookCount:books.length,hasConflicts:entryConflicts||conflicts.size>0,hasUnsupportedPrecision:unsupportedPrecision.size>0};
}
export function suggestWalletCurrencies(ownerId?:string):WalletCurrencySuggestion[]{
  return getWalletCurrencySuggestions(ownerId).suggestions;
}
