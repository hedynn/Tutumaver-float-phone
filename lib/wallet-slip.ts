export const slipFields: Record<string, Record<string,string>> = {
  "parking": {"place":"停车地点","entered":"入场时间","exited":"出场时间","duration":"停车时长","method":"支付方式","note":"附加项目","exit":"离场出口"},
  "bond": {"product":"债券名称","term":"债券期限","period":"计息期间","cycle":"付息频率"},
  "fundReturn": {"product":"基金名称","strategy":"基金类别","period":"收益期间","cycle":"分配周期","method":"分配方式"},
  "maturity": {"product":"产品名称","term":"产品期限","date":"到期日","method":"兑付方式"},
  "trade": {"product":"证券名称","code":"证券代码","quantity":"成交数量","price":"成交均价","fee":"交易费用"},
  "fuel": {"issuer":"加油品牌或经营单位","station":"加油站点","grade":"油品","volume":"加注量","pump":"油枪号","method":"支付方式"},
  "utility": {"provider":"收费单位","period":"缴费周期","service":"缴费项目","method":"扣费方式"},
  "service": {"project":"服务项目","orderNo":"服务单号","pickup":"取件时间","method":"支付方式"},
  "general": {"project":"交易项目","method":"付款方式"},
  "income": {"from":"收入来源","method":"入账方式"},
  "market": {
    "branch": "门店",
    "till": "收银机",
    "cashier": "收银员",
    "orderNo": "流水号",
    "method": "付款方式"
  },
  "toll": {
    "entry": "入口",
    "exit": "出口",
    "lane": "出口车道",
    "vehicle": "车辆类别",
    "method": "扣费方式"
  },
  "florist": {
    "orderNo": "取花号",
    "method": "取花方式",
    "pickup": "预约时间",
    "product": "花材",
    "size": "规格",
    "wrap": "包装",
    "ribbon": "丝带",
    "card": "卡片",
    "note": "制作备注"
  },
  "retail": {
    "branch": "门店",
    "floor": "楼层",
    "counter": "专柜",
    "orderNo": "销售单号",
    "pack": "包装方式"
  },
  "dining": {
    "orderNo": "取餐号",
    "method": "用餐方式",
    "table": "桌号",
    "guests": "用餐人数",
    "note": "口味备注"
  },
  "interest": {
    "product": "存款产品",
    "term": "存期",
    "cycle": "付息方式",
    "period": "入账月份",
    "method": "入账方式"
  },
  "dividend": {
    "product": "产品类别",
    "strategy": "配置方向",
    "cycle": "分配周期",
    "method": "分红方式"
  },
  "repayment": {
    "from": "还款来源",
    "to": "还款对象",
    "currency": "结算币种",
    "method": "还款渠道",
    "status": "处理状态"
  }
}
export type Slip = {
  type: string;
  items?: {name:string; qty:number; unitPrice:number}[];
  [key:string]: unknown;
};

// Display-only: a known branch must not be printed again inside the heading.
export function getReceiptMasthead(title: string, slip: Slip, bilingual = false): {heading: string;subtitle?: string} {
  if (bilingual || !["market", "retail"].includes(slip.type)) return {heading:title};
  const suffix = title.match(/^(.+?)\s*[（(]([^（）()]+)[）)]\s*$/);
  if (!suffix) {
    const retail = slip.type === "retail" && title.match(/^([^，。:：]{2,25}?(?:百货|商场|购物中心|生活服务站))\s*(.{2,24}(?:采购|购置|结算))$/);
    return retail ? {heading:retail[1].trim(),subtitle:retail[2].trim()} : {heading:title};
  }
  const [, name, raw] = suffix;
  const detail = raw.trim();
  const branch = typeof slip.branch === "string" ? slip.branch.trim() : "";
  return branch && detail === branch ? {heading:name.trim()} : {heading:title};
}

// Titles and detail belong to the ledger. Only supplementary, type-specific
// information goes into receipt. The same field list drives parsing and prompts.
const historicalOmissions = new Set(["entered", "exited", "pickup", "orderNo"]);
function receiptInstructions(historical: boolean) {
  const fields = historical ? Object.fromEntries(Object.entries(slipFields)
    .filter(([type]) => type !== "repayment")
    .map(([type, keys]) => [type, Object.fromEntries(Object.entries(keys).filter(([key]) => !historicalOmissions.has(key)))])
  ) : slipFields;
  return [
    "每笔流水都写 title（简短中文商户、机构或事项）、category（分类）、detail（必填的中文记录说明，交代用途、缘由或结算情况，不能只重复标题）。说明放在流水顶层，不用 receipt.note 替代。",
    "在同一条流水内附 receipt 对象，type 选下表英文键，只在对象内写该类型对应的英文属性，值为简短文本。未知字段省略，不能编造编号、日期、数量或金额。不要重复写系统已有的时间、账户、交易单号、合计和收入支出符号。",
    JSON.stringify(fields),
    "停车用 parking，停车与附加消费合并支付时 note 写附加项目，不拆账。加油用 fuel，issuer 写品牌或经营单位，station 写具体站点，两者不重复；油品、原单位加注量、油枪号和支付方式未知则省略，不从实付金额推算升数、油价。toll 高速仅填已知出入口和通行信息。utility 水电燃气或物业，写收费单位、项目和周期。",
    "service 洗护等服务，project 写服务内容和件数；general 用于寄存等其他支出，project 可写柜型。florist 只记本次订金、尾款或全款，product 写花材。market 超市、retail 百货、dining 餐饮保留各自门店、专柜或用餐信息；有商品明细时 receipt.items 写数组，每项 name、qty（正整数）、unitPrice（本币单价），数量乘单价的总和须等于本笔 amount。",
    "interest 存款派息、dividend 证券分红、bond 债券付息、fundReturn 基金收益、maturity 理财到期、trade 证券交割。product 写产品或证券名称，不加凭证标题；买入用 expense，卖出用 income，按实际扣款或到账金额记账，成交数量、均价和费用只填有依据的值，不能把赎回本金算成收益。其他外部入账用 income。",
    historical
      ? "回忆只补允许的独立流水。票据不写具体时刻、单号、人名或个人间结算，不生成报销、还款或兑换。"
      : "洗护和取花的 pickup 写已知取件时间，服务单号或取餐号等用 orderNo。已有依据的家庭零花钱入账用 income，category 写零花钱，title 写来源，detail 写用途；不要把工资、报销、内部划转或真实聊天收款写成零花钱。差旅报销入账用 income，category 写差旅报销，title 写具体费用项目，from 写付款部门，method 写入账方式；repayment 仅用于已有依据的信用卡还款。",
    "不得为了展示票样新增流水或改账户。真实转账、红包、货币兑换不由这里生成。"
  ].join("\n");
}
export const slipPrompt = receiptInstructions(false);
export const historicalSlipPrompt = receiptInstructions(true);

export function parseHistoricalSlip(raw: unknown): Slip | undefined {
  const slip = parseSlip(raw);
  if (!slip || slip.type === "repayment") return;
  for (const key of historicalOmissions) delete slip[key];
  return slip;
}
export const fuelDetailFields = ["grade", "volume", "pump"] as const;

// Legacy slips sometimes kept the station only in a structured title like “品牌（某某站）”.
// Leave arbitrary parentheticals and bilingual/multiline transaction titles untouched.
export function resolveFuelReceiptHeading(slip: Slip, transactionTitle: string) {
  const savedIssuer = typeof slip.issuer === "string" ? slip.issuer.trim() : "";
  const savedStation = typeof slip.station === "string" ? slip.station.trim() : "";
  const legacy = /^([^()（）|\n]+?)[（(]([^()（）|\n]+?(?:加油站|服务站|油站|站点|站))[）)]\s*$/.exec(transactionTitle.trim());
  const legacyBrand = legacy?.[1].trim() || "";
  const legacyIssuer = /^(?:加油|汽油|柴油|燃油)(?:费|支出|消费|付款|支付|交易)?$/.test(legacyBrand) ? "" : legacyBrand;
  const legacyStation = legacy?.[2].trim() || "";
  const matchingLegacyStation = legacyStation && (!savedStation || savedStation === legacyStation);
  const issuer = savedIssuer || (matchingLegacyStation ? legacyIssuer : "");
  const station = savedStation || ((!savedIssuer || savedIssuer === legacyIssuer) ? legacyStation : "");
  const heading = station || transactionTitle.trim() || "加油交易凭条";
  return { heading, issuer: issuer !== heading ? issuer : "" };
}

export function parseSlip(value:unknown): Slip | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const raw = value as Record<string,unknown>;
  const type = raw.type;
  if (typeof type !== "string" || !Object.hasOwn(slipFields,type)) return;
  const slip:Slip = {type};
  for (const key of Object.keys(slipFields[type])) {
    const v=raw[key];
    if (typeof v==="string" || typeof v==="number") slip[key]=String(v).trim().slice(0,36);
  }
  const items=raw.items;
  if (["market","retail","dining"].includes(type) && Array.isArray(items) && items.length && items.length<=40 &&
      items.every(x=>x && typeof x.name==="string" && x.name.trim() && Number.isSafeInteger(x.qty) && x.qty>0 &&
        Number.isFinite(x.unitPrice) && x.unitPrice>=0)) {
    slip.items=items.map(({name,qty,unitPrice})=>({name:name.trim().slice(0,60),qty,unitPrice}));
  }
  return slip;
}

export function balancedItems(slip:Slip, amount:number, currency:string) {
  const scale=currency==="JPY" || currency==="KRW" ? 1 : 100;
  const cents=(value:number)=>Math.round(value*scale);
  if (slip.items?.some(x=>Math.abs(x.unitPrice*scale-cents(x.unitPrice))>1e-6)) return;
  if (slip.items?.reduce((sum,x)=>sum+x.qty*cents(x.unitPrice),0)===cents(Math.abs(amount))) return slip.items;
}

export function resolveSlip(receipt:Slip|undefined, label:string, income:boolean): Slip {
  const typeHint=receipt?.type;
  const valid=typeHint && Object.hasOwn(slipFields,typeHint) &&
    (typeHint==="trade" || income===["interest","dividend","income","bond","fundReturn","maturity"].includes(typeHint));
  // Resolve specific investment events before the generic types used in older snapshots.
  const security=/股票|证券|国债|债券|基金|股权|股市|ETF|A股|港股/i.test(label);
  let event:string|undefined;
  if (security && /买入|卖出|买进|卖出交割|买卖成交/.test(label)) event="trade";
  else if (income) {
    if (/国债|债券|地方债|企业债|公司债/.test(label) && !/基金/.test(label) && /付息|兑息|利息|派息|票息/.test(label)) event="bond";
    else if (/理财/.test(label) && /到期|兑付|赎回/.test(label)) event="maturity";
    else if (/基金|ETF/i.test(label) && /收益|分红|派息|红利/.test(label) && !/赎回本金/.test(label)) event="fundReturn";
    else if (/股息|股利|现金分红|红利入账|股票分红|证券分红/.test(label)) event="dividend";
  }
  if (event && (!valid || ["income","general","dividend","interest"].includes(typeHint || ""))) {
    return {...receipt,type:event,items:undefined};
  }
  if (receipt && valid && receipt.type !== "general" && receipt.type !== "income") return receipt;
  const rules: [string,RegExp][] = income ? [
    ["interest",/存款利息|存单派息|结息|利息入账/]
  ] : [
    ["repayment",/信用卡还款|偿还信用卡/],["parking",/停车|泊车|车位费/],
    ["fuel",/加油站|加油费|汽油|柴油|燃油费/],["toll",/高速通行|高速费|过路费|通行费|ETC/i],
    ["utility",/水务|水费|电费|燃气|供暖|物业|生活缴费|话费|宽带费/],
    ["service",/洗护|洗衣|干洗|维修|理发|保洁|洗车/],
    ["florist",/花店|鲜花|花束|花艺/],["market",/生鲜|菜场|超市|便利店|小卖部|综合服务社|杂货/],
    ["dining",/餐饮|面馆|餐厅|咖啡|饭店|火锅|小吃|茶饮|外卖/],
    ["retail",/百货|商场|专柜|服饰|服装|文体|办公日用|用品|购物|采购/]
  ];
  const type=rules.find(([,pattern])=>pattern.test(label))?.[0];
  if (type) return {type};
  return valid && receipt ? receipt : {type:income?"income":"general"};
}
