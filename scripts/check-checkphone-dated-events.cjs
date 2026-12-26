// Real merge/recall helpers: both explicit dates and stored midnight instants.
const assert=require("node:assert/strict"),fs=require("node:fs"),ts=require("typescript");
function load(file,imports={}){const out={};new Function("exports","require",ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(out,n=>{assert.ok(n in imports,n);return imports[n]});return out;}
const date=load("lib/checkphone-record-date.ts"),imports={"./checkphone-record-date":date};
const {appendCheckPhoneHistoricalRun:recall}=load("lib/checkphone-historical-run.ts",imports);
const {mergePhoneHistory:accumulate}=load("lib/checkphone-history.ts",imports);
const a={start:"2026-11-19",end:"2026-11-23"},b={start:"2026-11-24",end:"2026-11-30"};
function events(app,section,row,extras={},field="createdAt"){
 const first=recall(app,null,{...extras,[section]:[{...row,[field]:"2026-11-20"}]},a);
 assert.equal(first.added,1,app);
 const previous=first.payload[section][0],dayTwo={...row,[field]:"2026-11-25"};
 const second=recall(app,{payload:first.payload},{...extras,[section]:[dayTwo]},b);
 assert.equal(second.added,1,app);assert.equal(second.payload[section][0],previous,app);
 assert.equal(recall(app,{payload:second.payload},{...extras,[section]:[dayTwo]},b).added,0,app);
 const current={...row,[field]:"2026-12-23"},third=accumulate(second.payload,{...extras,[section]:[current]});
 assert.equal(third[section].length,3,app);assert.equal(third[section][0][field],"2026-12-23",app);
 assert.equal(third[section].find(x=>x.id===previous.id),previous,app);
 assert.equal(accumulate(third,{...extras,[section]:[current]})[section].length,3,app);
 return third;
}
for(const zone of ["Asia/Shanghai","America/Los_Angeles"]){
 process.env.TZ=zone;
 const browser={id:"same",title:"同一个页面",siteTitle:"网站",urlLabel:"https://example.org/read",content:"内容"};
 events("browser","history",browser,{bookmarks:[]});
 events("youtube","watchHistory",{id:"vid",title:"同一视频",channelName:"频道"},{watchLater:[],likedVideos:[]});
 events("bilibili","watchHistory",{id:"vid",title:"同一视频",upName:"UP",visualDescription:"同一内容"},{favorites:[]});
 events("reddit","posts",{id:"post",title:"再次经历",body:"内容"},{comments:[],profile:{}});
 events("douban","activities",{id:"activity",title:"同一天活动",body:"同一主题"},{myGroups:[],repliedTopics:[],publishedTopics:[],profile:{}});
 // A prior faulty mixed historical ID must not override the actual date, nor
 // change the day if its stored calendar date is still the original one.
 const mixed={id:"history-simulation:2026-11-20:old",historicalContinuityInvalidated:true};
 assert.equal(date.checkPhoneHistoricalDisplayDay(mixed,"2026-12-23"),"");
 assert.equal(date.checkPhoneEventDay(mixed,"2026-12-23"),"2026-12-23");
 assert.equal(date.checkPhoneHistoricalDisplayDay(mixed,"2026-11-20"),"2026-11-20");
 assert.equal(date.checkPhoneSectionEventDay("history",{...mixed,createdAt:"昨天"}),"");
 assert.equal(date.checkPhoneHistoricalDisplayDay({},"2026-12-23"),"");
 assert.equal(date.checkPhoneHistoricalDisplayDay({id:mixed.id},"2026-11-19T16:00:00Z"),"2026-11-20");
 // Entities remain entities: a re-saved favorite is not a new viewing event.
 const vid={id:"fav",title:"视频",channelName:"频道",createdAt:"2026-11-20"};
 const fav=recall("youtube",null,{watchLater:[vid],watchHistory:[],likedVideos:[]},a);
 assert.equal(recall("youtube",{payload:fav.payload},{watchLater:[{...vid,createdAt:"2026-11-25"}],watchHistory:[],likedVideos:[]},b).added,0);
 const entity={id:"book",title:"同一本书",author:"作者",progressLabel:"20%"};
 assert.equal(accumulate({currentBooks:[entity]},{currentBooks:[{...entity,progressLabel:"40%"}]}).currentBooks.length,1);
}
console.log("PASS distinct dates for browser/video/social events, same-day replay, normal/recalled coexistence in UTC+8 and negative offset, historical-display invalidation and retained entity identity.");
