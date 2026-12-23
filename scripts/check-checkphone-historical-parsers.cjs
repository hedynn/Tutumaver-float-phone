// Exercise production tagged parsers and normalization for one-off history.
const assert=require("node:assert/strict"), fs=require("node:fs"), ts=require("typescript");
const src=ts.createSourceFile("lib/checkphone-engine.ts",fs.readFileSync("lib/checkphone-engine.ts","utf8"),ts.ScriptTarget.Latest,true);
function locate(name) {
 const ast=src.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text===name ||
   ts.isVariableStatement(s)&&s.declarationList.declarations.some(n=>n.name.getText(src)===name));
 assert.ok(ast,name);return ast.getText(src).replace(/^export /,"");
}
const functions=[
 "parseTakeoutTaggedFields","parseNotesBlockPayload","normalizeBrowserPayload","normalizeNotesPayload","deriveNotePreview","parseNotesPinned",
 "parsePhotosBlockPayload","parsePhotoAlbumBlocks","parsePhotoEntryBlocks","parsePhotosBoolean","normalizePhotosPayload",
 "derivePhotoTone","slugifyCheckPhoneId","createUniqueCheckPhoneId",
 "parseRedditBlockPayload","parseRedditSectionBlocks","parseRedditNumericField","normalizeRedditMultilineText","normalizeRedditPayload",
 "parseDoubanBlockPayload","parseDoubanActivityFields","extractTopLevelTaggedBlocks","parseDouyinTaggedFields","parseBlockInteger","parseCheckPhoneMetricInteger",
 "parseReadingBlockPayload","parseReadingBookFields","deriveReadingTone","normalizeReadingPayload","parseBlockList",
 "parseYoutubeBlockPayload","parseYoutubeSectionEntries","parseYoutubeNumericField","normalizeYoutubePayload","parseCheckPhoneBatchAppOutput",
 "parseBilibiliBlockPayload","parseBilibiliNumericField","normalizeBilibiliPayload",
 "parseSteamBlockPayload","parseSteamNumericField","parseSteamProgressField","clampSteamProgressPercent","normalizeSteamPayload",
 "parseEmailBlockPayload","parseBlockBoolean","normalizeEmailPayload","buildEmailPreview",
 "DOUBAN_ACTIVITY_LABELS","DOUBAN_ACTIVITY_TYPE_MAP","normalizeDoubanActivityType","normalizeDoubanPayload",
];
const extraRoots=["Music","Douyin","Instagram","Xiaohongshu","Weibo","Shopping"]
 .flatMap(name=>["parse"+name+"BlockPayload","normalize"+name+"Payload"]);
const declarations=new Map(src.statements.flatMap(node=>ts.isFunctionDeclaration(node)&&node.name ? [[node.name.text,node]] :
 ts.isVariableStatement(node) ? node.declarationList.declarations.map(d=>[d.name.getText(src),node]) : []));
const wanted=new Set(functions), extraNodes=new Set();
function deps(name){if(wanted.has(name))return;wanted.add(name);const node=declarations.get(name);
 if(!node)return;extraNodes.add(node);function visit(n){if(ts.isIdentifier(n)&&declarations.has(n.text))deps(n.text);ts.forEachChild(n,visit);}visit(node);}
extraRoots.forEach(deps);
const more=[...extraNodes].sort((a,b)=>a.pos-b.pos).map(n=>n.getText(src).replace(/^export /,""));
const code=ts.transpileModule([...functions.map(locate),...new Set(more)].join("\n"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
class MidnightInShanghai extends Date {
  constructor(...args){super(...(args.length ? args : ["2026-12-22T00:15:00+08:00"]));}
}
const read=new Function("stripJsonWrapperNoise","parseCheckPhoneMetricValue","BROWSER_SITE_TITLE_LABELS","Date","attachYoutubeNativeRefs","formatSnapshotSummary","CHECKPHONE_APP_SPECS","splitBilingualText","normalizeBilingualTextInput",code+";return {"+functions.join(",")+"}")(
 x=>x,x=>x===""||x==null?NaN:Number(x),[],MidnightInShanghai,()=>{throw new Error("should never attach native references in history");},()=>"",Object.fromEntries(["youtube","bilibili","steam","email","music","douyin","instagram","xiaohongshu","weibo","shopping"].map(id=>[id,{label:id}])),()=>null,x=>x);
const notes=Array.from({length:15},(_,i)=>`#备忘录${i+1}\n[标题]纸张记录 ${i+1}\n[时间]2026-11-10\n[正文]一段完整正文。`).join("\n");
const noteDraft=read.parseNotesBlockPayload(notes).parsed;
assert.equal(read.normalizeNotesPayload(noteDraft).notes.length,9);
assert.equal(read.normalizeNotesPayload(noteDraft,true).notes.length,15);
const photos=Array.from({length:7},(_,i)=>`#相簿${i+1}\n[名称]纸张 ${i+1}\n`+Array.from({length:4},(_,j)=>`##照片${j+1}\n[标题]手作 ${i}-${j}\n[时间]2026-11-10\n[地点]桌边\n[描述]一页展开的纸张。\n[预览符号]纸`).join("\n")).join("\n");
const photoDraft=read.parsePhotosBlockPayload(photos).parsed;
assert.equal(read.normalizePhotosPayload(photoDraft).photos.length,24);
assert.equal(read.normalizePhotosPayload(photoDraft,true).photos.length,28);
assert.equal(read.normalizePhotosPayload(photoDraft,true).albums.length,7);
const reddit=read.parseRedditBlockPayload("#Posts\n##帖子1\n[社区]r/paper\n[标题]折页整理\n[正文]把纸按薄厚归类后更容易查找。\n[时间]2026-11-10\n[赞同量]0\n[评论量]0\n[浏览量]0\n[感受]想记住这个方法。").parsed;
assert.equal(read.normalizeRedditPayload(reddit),null,"normal still requires original profile and both sections");
assert.equal(read.normalizeRedditPayload(reddit,{name:"角色"}).posts.length,1,"dated historical one-sided results can append");
const ds=Array.from({length:20},(_,i)=>`#动态${i+1}\n[类型]广播\n[标题]票根整理 ${i}\n[时间]2026-11-10\n[正文]按来源分开放。`).join("\n");
const douban=read.parseDoubanBlockPayload(ds).parsed;
assert.equal(read.normalizeDoubanPayload(douban).activities.length,16);
assert.equal(read.normalizeDoubanPayload(douban,true).activities.length,20);
const missingDate={history:[{title:"手作记录",content:"没给日期。"}],bookmarks:[]};
assert.equal(read.normalizeBrowserPayload(missingDate,true),null,"historical mode cannot treat a synthesized current timestamp as an explicit date");
assert.equal(read.normalizeBrowserPayload(missingDate).history[0].createdAt,"2026-12-21T16:15:00.000Z","normal browser retains existing fallback: local after midnight appears as UTC yesterday");
assert.equal(read.normalizeBrowserPayload({history:[{title:"手作记录",createdAt:"2026-11-10",content:"用于整理纸张。"}]},true).history[0].createdAt,"2026-11-10");
const legacyDouban={myGroups:[{id:"fake",name:"不补小组",coverIcon:"杯",memberCount:20,latestUpdate:"组内新活动",updatedAt:"2026-11-10"}]};
assert.equal(read.normalizeDoubanPayload(legacyDouban).activities.length,1);
assert.equal(read.normalizeDoubanPayload(legacyDouban,true),null,"historical groups must not be converted into an activity");
const poison={...douban,profile:{name:"虚构资料",bio:"不许写入",followerCount:999}};
assert.equal(read.normalizeDoubanPayload(poison,true).profile.followerCount,0);
assert.notEqual(read.normalizeDoubanPayload(poison,true).profile.name,"虚构资料");
const shelf=(n,author)=>`#书架${n}\n[书名]同名书\n[作者]${author}\n[图标]📚\n[状态]reading\n[进度]少量\n[简介]一册虚构书目。\n[标签]笔记`;
const readText=[shelf(1,"作者甲"),shelf(2,"作者乙"),
 "#笔记1\n[书名]同名书\n[作者]作者乙\n[标题]作者明确\n[正文]独立的笔记。\n[时间]2026-11-10",
 "#笔记2\n[书名]同名书\n[标题]作者不明\n[正文]不应误连。\n[时间]2026-11-10"
].join("\n");
const reading=read.normalizeReadingPayload(read.parseReadingBlockPayload(readText,true).parsed,true);
assert.equal(reading.notes.length,1);
assert.equal(reading.notes[0].bookId,reading.libraryBooks[1].id);
assert.equal(read.normalizeReadingPayload(read.parseReadingBlockPayload(readText).parsed).notes.length,2,"normal reading parsing unchanged");
const youtube="#观看记录\n##视频1\n[标题]纸艺教程\n[频道]手作频道\n[时间]2026-11-10\n[时长]03:22\n[播放量]0\n[看到哪了]01:20 / 03:22\n[当时状态]试着跟着做。\n[感受]和笔记很搭。\n#关联作品\n##视频1\n[作品ID]video:real";
const parsedYoutube=read.parseCheckPhoneBatchAppOutput("youtube",youtube,"role","角色",{source:null});
assert.equal(parsedYoutube.payload.watchHistory.length,1);
assert.equal(parsedYoutube.payload.watchHistory[0].createdAt,"2026-11-10");
assert.doesNotMatch(parsedYoutube.payload.watchHistory[0].feeling,/作品ID/);
assert.equal(parsedYoutube.payload.nativeRefs,undefined);
assert.equal(parsedYoutube.payload.watchLater.length,0);
const bili="#观看记录\n##视频1\n[标题]纸艺\n[UP主]手作号\n[图标]纸\n[画面描述]桌上有折纸。\n[时间]2026-11-10\n[时长]03:22\n[播放量]0\n[看到哪了]01:20 / 03:22\n[当时状态]边看边折。\n[感受]容易跟上。";
assert.equal(read.parseCheckPhoneBatchAppOutput("bilibili",bili,"role","角色",{source:null}).payload.watchHistory[0].createdAt,"2026-11-10");
const play="#最近在玩\n##游戏1\n[游戏名]纸页之谜\n[图标]纸\n[类型]解谜\n[总时长]8\n[近两周时长]3\n[进度]32\n[上次游玩]2026-11-10\n[状态]在玩\n[感想]关卡不赶时间。";
assert.equal(read.parseCheckPhoneBatchAppOutput("steam",play,"role","角色",{source:null}).payload.recentlyPlayed[0].lastPlayedAt,"2026-11-10");
assert.equal(read.parseCheckPhoneBatchAppOutput("steam",play,"role","角色").payload,null);
const mail="#邮件1\n[发件人]纸艺社\n[主题]周末的折页手册\n[时间]2026-11-10\n[正文]这周的折页练习可以从最基础的三折开始。";
assert.equal(read.parseCheckPhoneBatchAppOutput("email",mail,"role","角色",{source:null}).payload.emails[0].timeLabel,"2026-11-10");
const extraCases=[
 ["music","#最近播放1\n[歌名]旧旋律\n[歌手]某音乐人\n[专辑]纸页\n[图标]♫\n[时长]3:00\n[备注]那阵子的听感。","recentTracks"],
 ["douyin","#作品\n##帖子1\n[博主]手作号\n[帖子标题]折页\n[帖子正文]用旧纸练习折页。\n[图标]纸\n[时间]2026-11-10","works"],
 ["instagram","#帖子\n##帖子1\n[图标]纸\n[画面描述]木桌上的余纸。\n[发帖时间]2026-11-10\n[正文]第一次做小册子。\n[点赞量]0\n[评论量]0\n[分享量]0","posts"],
 ["xiaohongshu","#首页笔记1\n[作者]纸艺小屋\n[标题]折页整理\n[正文]把用过的纸沿中线折起来。\n[图标]纸\n[点赞]0\n[评论数]0\n[收藏]0\n[标签]手作","homeNotes"],
 ["weibo","#首页微博1\n[作者]附近书店\n[身份]读者\n[正文]今天适合坐窗边整理票根。\n[图标]纸\n[转发]0\n[评论数]0\n[点赞]0","homePosts"],
 ["shopping","#最近浏览1\n[名称]纸盒\n[店铺]文具铺\n[价格]参考价\n[说明]放手账附件。\n[图标]盒","recentlyViewed"],
];
for(const [app,raw,field] of extraCases){
 const output=read.parseCheckPhoneBatchAppOutput(app,raw,"role","角色",{source:null}).payload;
 assert.ok(output?.[field]?.length,app);
 if(["music","xiaohongshu","weibo","shopping"].includes(app))assert.equal(output[field][0].createdAt,undefined,app);
 if(app==="shopping"){assert.equal(output.orders.length,0);assert.equal(output.cartItems.length,0);}
 if(app==="xiaohongshu"||app==="weibo")assert.equal(output.messageThreads.length,0);
 if(app==="douyin"||app==="instagram"){
   const undated=read.parseCheckPhoneBatchAppOutput(app,raw.replace("2026-11-10","昨天"),"role","角色",{source:null}).payload;
   assert.equal(undated?.[field]?.length??0,0,app);
 }
}
console.log("PASS 9 expanded tagged parser formats: B站, Steam, email, music, Douyin, Instagram, Xiaohongshu, Weibo, shopping.");
console.log("PASS actual history-mode tagged records: Notes 15, Photos 28/7 albums, Reddit post-only, Douban 20; ordinary caps/requirements unchanged");
