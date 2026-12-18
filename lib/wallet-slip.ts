export const slipFields: Record<string, Record<string,string>> = {
  "parking": {"place":"停车地点","entered":"入场时间","exited":"出场时间","duration":"停车时长","method":"支付方式","note":"附加项目"},
  "bond": {"product":"债券名称","term":"债券期限","period":"计息期间","cycle":"付息频率"},
  "fundReturn": {"product":"基金名称","strategy":"基金类别","period":"收益期间","cycle":"分配周期","method":"分配方式"},
  "maturity": {"product":"理财产品","term":"产品期限","date":"到期日","method":"兑付方式"},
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

export const slipPrompt = "每笔流水在该条内附 receipt 对象，type 取以下英文键，按对应字段填写简短文本，未知省略：" +
  JSON.stringify(slipFields) +
  "。parking 停车及附带消费，有依据时才填起止时间和时长，混合消费不擅自拆分，fuel 加油：issuer（品牌或经营单位）和 station（具体站点）分开写，不重复；油品、原单位加注量、油枪号和支付方式只填有明确依据的项，未知则省略，不从实付金额推算升数、油价，也不在小票中另造金额、时间、账户或单号。utility 水电燃气及物业，service 洗护等服务。其余支出 general，其他入账 income。market 生鲜超市及小卖部、retail 百货及文体用品、dining 餐饮可附 items 数组，每项 name、qty(正整数)、unitPrice(本币单价)，合计须等于本笔金额。toll 高速只填已知方向，florist 花店仅记本次订金、尾款或全款，interest 存款派息、dividend 股票及证券分红、bond 国债或债券付息、fundReturn 基金收益或分红、maturity 理财到期兑付、trade 证券买卖交割（买入支出、卖出入账），不得将赎回本金计为收益，不推算未提供的持仓、成交价或手续费、repayment 信用卡还款。不要为凑票据新增流水或修改账户。";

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
