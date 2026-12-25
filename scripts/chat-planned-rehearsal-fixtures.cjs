// Time Letters plan-field evidence + final answer rehearsal. These synthetic
// examples exercise structural variants, not the user's private source text.
const plannedFields=[
    "天气=小雨","心情=平静","好感度=80","地点=车站",
    "准备事项=把借来的雨伞整理到门旁，给客人留一杯热水，稍后核对书单并准备出门。"
];
const plannedPanel="[状态栏]\n"+plannedFields.join("\n")+"\n[/状态栏]";
const plannedBody="我已经到站了。\n\n[表情包:早点睡]\n\n记得带伞。";
const plannedAnswer=plannedPanel+"\n\n"+plannedBody;
const officialPlan=[
    "本次追问计划时间（角色此刻的叙事时间）：2030年01月02日 18:05。",
    "原定约定时间（按设备当前时间格式显示）：2030年01月02日 18:00。",
    "本轮消息的叙事时间与显示时间均为本次追问计划时间。",
].join("\n");
const primaryPlan=[
    "- 本轮叙事时间与显示时间：2030年01月02日 18:05。",
    "- 此前约定：2030年01月02日 18:00。",
].join("\n");
const positiveHandoff="准备调用 `append_chunk` 两次，把排版检查留在草稿。\n";
const plannedFencedDraft=[
    "重新看一下这轮任务的资料！","\""+officialPlan+"\"","计算字符数：",
    "Chunk 1（状态栏）：","\x60\x60\x60",plannedPanel,"\x60\x60\x60","",
    "Chunk 2（所有聊天消息）：","\x60\x60\x60",plannedBody,"\x60\x60\x60","",
].join("\n");
const countedPrior=[...plannedFields.slice(0,-1),plannedFields.at(-1).replace("稍后","随后")];
const quotedRow=s=>"`"+s+"`";
const plannedCountedDraft=[
    "依照本轮任务继续。",primaryPlan,"计算字符数：",
    plannedPanel.replace("地点=车站","地点=书店"),"",
    "核对 Chunk 1 的字数和字段：",quotedRow("[状态栏]"),...countedPrior.map(quotedRow),quotedRow("[/状态栏]"),
    "Chunk 2：","逐条检查：",...plannedBody.split(/\n+/).map((s,i)=>i+1+". "+quotedRow(s)+(s.startsWith("[")?"":" ("+s.length+"字)")),"",
].join("\n");
module.exports={plannedFields,plannedPanel,plannedBody,plannedAnswer,officialPlan,primaryPlan,positiveHandoff,plannedFencedDraft,plannedCountedDraft,quotedRow};

const schemaNames=["天气","心情","位置","计划"];
const schemaContract="[状态栏]\n"+schemaNames.map(name=>name+"=").join("\n")+"\n[/状态栏]";
const schemaPanel="[状态栏]\n天气=晴\n心情=轻松\n位置=书店\n计划=买书\n[/状态栏]";
const contextNames={characterName:"林舟",userName:"小宁"};
const schemaBody="我已经到书店了。\n\n要不要一起来挑书？\n\n[表情包:早点睡]";
const schemaAnswer=schemaPanel+"\n\n"+schemaBody;
const schemaPlan=[
    "用户小宁刚刚给林舟发了几条消息。",
    "1. 对方想买一本书。",
    "2. 对方正在门口等。",
    "",
    "3. 状态栏：依次填写天气、心情、位置、计划。",
    "4. 聊天消息自然分条。",
    "- 不要输出时间戳。",
    "",
    "开始生成回复。",
    "",
].join("\n");
Object.assign(module.exports,{schemaNames,schemaContract,schemaPanel,schemaBody,schemaAnswer,schemaPlan,contextNames});

// Exact split rehearsal from a scheduled turn, synthetic text only.
const proactivePrefix=[
    "录入信息提示：","现在是主动联系任务。","当前气泡显示时间和叙事时间：2030年1月6日16:16，星期五。",
    "距离计时基准消息（13:24）：2小时51分钟。","核对字数：","让我们精确数一下Chunk 1的字数：",
    "```",schemaPanel,"```","总计：40个字符。","Chunk 2（正文部分）：","```",schemaBody,"```",
    "直接连续调用两次 `append_chunk` 即可。","",
].join("\n");
Object.assign(module.exports,{proactivePrefix,proactiveRaw:proactivePrefix+schemaAnswer});
