const assert = require("node:assert/strict");
const fs = require("node:fs");
const esbuild = require("esbuild");
const {JSDOM} = require("jsdom");
require("fake-indexeddb/auto");
const dom=new JSDOM("",{url:"https://fixture.invalid"});
for(const k of ["window","document","localStorage","CustomEvent","StorageEvent","Event"])global[k]=k==="window"?dom.window:dom.window[k];
window.indexedDB=global.indexedDB;window.IDBKeyRange=global.IDBKeyRange;
const requests=[];
global.fetch=async(url,opts)=>{requests.push(JSON.parse(opts.body));return new Response(JSON.stringify({choices:[{message:{role:"assistant",content:"[朋友圈]今天做了一本纸质手册。[/朋友圈]\n[NPC点赞]访客[/NPC点赞]\n[NPC评论]访客: 颜色很协调。[/NPC评论]"}}]}),{headers:{"Content-Type":"application/json"}})};
(async()=>{
 const result=await esbuild.build({stdin:{resolveDir:process.cwd(),contents:`
export {hydrateSettingsDb} from "./lib/settings-db"; export {hydrateKvDb} from "./lib/kv-db";
export {saveCharacters} from "./lib/character-storage";
export {createCharacterWorldGroup,moveCharacterToWorld} from "./lib/character-world-storage";
export {loadBindingConfig,saveBindingConfig,saveApiConfigs} from "./lib/settings-storage";
export {loadMemoryConfig,saveMemoryConfig} from "./lib/memory-storage";
export {hydrateMomentsStorage,saveMomentPosts,loadMomentPosts,addMomentComment,updateMomentComment,loadPendingReactions} from "./lib/moments-storage";
export {buildProviderRequest,toLlmRequestMessages} from "./lib/llm-provider-adapter";
export {loadNativeTimeline,prepareShortTermContext} from "./lib/short-term-assembler";
export {resolveAssemblerInput,buildPostMessages,buildReplyMessages,buildCommentMessages,triggerAIPost} from "./lib/moments-engine";`},plugins:[{name:"private-test-entry",setup(b){b.onLoad({filter:/[/\\]moments-engine\.ts$/},a=>({contents:fs.readFileSync(a.path,"utf8")+"\nexport {resolveAssemblerInput,buildPostMessages,buildReplyMessages,buildCommentMessages,triggerAIPost};",loader:"ts"}));b.onLoad({filter:/netflix-storage\.ts$/},a=>({contents:fs.readFileSync(a.path,"utf8").replace(/(function netflixPausedContext\([^)]*\)[^{}]*\{)/,(m)=>m+"if((globalThis as any).__fixtureNetflixTransient)return (globalThis as any).__fixtureNetflixTransient;"),loader:"ts"}))}}],bundle:true,platform:"node",jsx:"automatic",write:false});
 const mod={exports:{}};new Function("module","require",result.outputFiles[0].text)(mod,require);const a=mod.exports;
 await a.hydrateKvDb();await a.hydrateSettingsDb();await a.hydrateMomentsStorage();
 const date=i=>new Date(Date.UTC(2025,1,1,0,0,i)).toISOString();
 const char={id:"artist",name:"阿青",persona:"喜欢城市写生",createdAt:date(0),updatedAt:date(0)},other={...char,id:"reader",name:"读者乙"};
 const visitor={...char,id:"visitor",name:"异界读者"};a.saveCharacters([char,other,visitor]);
 a.moveCharacterToWorld(visitor.id,a.createCharacterWorldGroup("独立世界").id);
 const cfg={id:"fixture",provider:"OpenAI",baseUrl:"https://fixture.invalid/v1",apiKey:"fixture",defaultModel:"fixture"};
 a.saveApiConfigs([cfg]);a.saveBindingConfig({...a.loadBindingConfig(),globalDefaults:{apiConfigId:"fixture"}},false);
 const mem=a.loadMemoryConfig();a.saveMemoryConfig({...mem,shortTermTokenBudget:100000});
 const data=Array.from({length:6},(_,i)=>({id:"p"+i,authorType:"character",authorId:char.id,createdAt:date(100-i),content:"样本笔记"+i+"｜"+"记录街区树木的观察过程。".repeat(15),photoDescription:"相片说明"+i,location:"地点"+i,likes:[],visibility:[char.id,other.id]}));
 const p=data[0];const twin={...p,id:"unrelated",authorType:"user",authorId:"user",location:"另一地点"};
 a.saveMomentPosts([...data,twin]);const count=(s,sub)=>s.split(sub).length-1;
 const wire=m=>a.buildProviderRequest(cfg,null,a.toLlmRequestMessages(m)).body.messages.map(x=>x.content).join("\n");
 const stripSpans=input=>({...input,unifiedRecentItems:input.unifiedRecentItems?.map(x=>({...x,momentBodySpans:undefined}))});
 const resolve=(task)=>a.resolveAssemblerInput(char.id,task);
 const r=await resolve("post"),eff=wire(a.buildPostMessages(r.input)),old=wire(a.buildPostMessages(stripSpans(r.input)));
 assert.equal(count(old,p.content),3);assert.equal(count(eff,p.content),2); // same text, independent post ID
 assert.equal(count(eff,data[5].content),1);assert.equal(count(eff,data[1].content),1);assert(eff.includes("相片说明0")&&eff.includes("另一地点"));
 const changed={...p,content:"编辑后的独立正文，只应出现在当前的防重列表中。"};a.saveMomentPosts([changed,...data.slice(1),twin]);
 const edited=wire(a.buildPostMessages(r.input));assert.equal(count(edited,changed.content),1);assert.equal(count(edited,p.content),2);
 a.saveMomentPosts(data);
 for(const n of [1,100]){
  let target;for(let i=n===1?0:1;i<n;i++)target=a.addMomentComment({postId:p.id,authorType:"user",authorId:"user",createdAt:date(200+i),content:"问题"+String(i).padStart(3,"0")+"。"+"这张卡片的标签该如何安排？".repeat(5)});
  const resolved=await resolve("reply"),choices=[{characterId:char.id,character:char,comment:target,commentId:target.id}];
  const messages=await a.buildReplyMessages(p,choices,resolved),text=wire(messages);
  const previous=await a.buildReplyMessages(p,choices,{...resolved,input:stripSpans(resolved.input)});
  const task=previous.find(x=>typeof x.content==="string"&&x.content.includes("本次新互动："));
  const options=JSON.parse(task.content.split("本次新互动：")[1]);assert.equal(options[0].收到的评论,"见快照[c"+n+"]");
  const publicLine=task.content.includes(target.content)?null:previous.flatMap(x=>typeof x.content==="string"?x.content.split("\n"):[]).find(line=>line.startsWith("- [c"+n+"] "));assert(publicLine);
  options[0].收到的评论=publicLine.slice(("- [c"+n+"] ").length);task.content=task.content.split("本次新互动：")[0]+"本次新互动："+JSON.stringify(options);
  const before=wire(previous);
  assert.equal(count(before,p.content),2);assert.equal(count(before,target.content),3);
  assert.equal(count(text,p.content),1);assert.equal(count(text,target.content),1);
  assert(text.includes("相片说明0")&&text.includes("地点0")&&text.includes("[c"+n+"]"));
  const commentWire=wire(await a.buildCommentMessages(p,resolved));assert.equal(count(commentWire,target.content),1);
  console.log(n+" comments; provider text chars before="+before.length+", after="+text.length);
  if(n===100){
   const newer=a.updateMomentComment(target.id,{content:"修改后内容，和时间线旧稿不能混淆也不能覆盖旧稿。"});
   const updated=wire(await a.buildReplyMessages(p,[{...choices[0],comment:newer}],resolved));
   assert.equal(count(updated,newer.content),1);assert.equal(count(updated,target.content),1);
   for(const taskName of ["npc","npc_reply"]){const shared=await resolve(taskName);assert.equal(shared.input.unifiedRecentItems.length,0);assert.equal(shared.input.longTermMemories,"");assert.equal(shared.input.coreMemories,"");}
   const shared=await resolve("npc_reply"),multi=wire(await a.buildReplyMessages(p,[{...choices[0],comment:newer,npcName:"访客"},{...choices[0],character:other,characterId:other.id,comment:newer}],shared));
   const privateNote="只有照片主人知道的备注";const photoPost={...p,photoStoryContext:{authorId:char.id,authorizedCharacterIds:[char.id],photoNote:privateNote}};
   const hidden=a.addMomentComment({postId:p.id,authorType:"character",authorId:visitor.id,createdAt:date(340),content:"独立世界的不可见评论"});
   const selfOnly=wire(await a.buildCommentMessages(photoPost,resolved));const publicOnly=wire(await a.buildReplyMessages(photoPost,[{...choices[0],comment:newer,npcName:"访客"},{...choices[0],character:other,characterId:other.id,comment:newer}],shared));
   assert(selfOnly.includes(privateNote));assert(!publicOnly.includes(privateNote)&&!publicOnly.includes(hidden.content)&&!selfOnly.includes(hidden.content));
   assert(multi.includes("访客")&&multi.includes("读者乙")&&multi.includes('编号":2')&&!multi.includes(data[4].content));
  }
 }
 const historicalPost={...p,id:"historical-window",createdAt:date(385),content:"期限内可关联的旧动态",likes:[
  {authorType:"npc",authorId:"old-like",authorName:"期内点赞",createdAt:date(410)},
  {authorType:"npc",authorId:"future-like",authorName:"期限以后点赞",createdAt:date(452)}
 ]};
 const futurePost={...p,id:"future-window",createdAt:date(460),content:"期限后才发的动态"};
 a.saveMomentPosts([...data,historicalPost,futurePost]);
 const inside=a.addMomentComment({postId:historicalPost.id,authorType:"user",authorId:"user",createdAt:date(420),content:"期限内评论"});
 const future=a.addMomentComment({postId:historicalPost.id,authorType:"user",authorId:"user",createdAt:date(450),content:"期限以后评论"});
 const timebox={afterTimestamp:date(400),beforeTimestamp:date(430),timeAware:true};
 const packed=a.loadNativeTimeline(char.id,timebox).find(x=>x.id===historicalPost.id);
 assert.equal(packed.timestamp,inside.createdAt);
 assert.match(packed.content,/期限内可关联的旧动态/);
 assert.match(packed.content,/期限内评论/);
 assert.match(packed.content,/期内点赞/);
 assert.doesNotMatch(packed.content,/期限以后评论|期限以后点赞/);
 assert(!a.loadNativeTimeline(char.id,timebox).some(x=>x.id===futurePost.id));
 const unbounded=a.loadNativeTimeline(char.id).find(x=>x.id===historicalPost.id);
 assert(unbounded.content.includes(future.content));
 assert.match(unbounded.content,/期限以后点赞/);
 assert(a.loadNativeTimeline(char.id).some(x=>x.id===futurePost.id));
 global.__fixtureNetflixTransient={id:"paused-test",timestamp:date(395),content:"暂时看了剧集，当前暂停的剧"};
 const ordinary=a.prepareShortTermContext(char.id,"checkphone",{...timebox});
 assert(ordinary.unifiedRecentItems.some(x=>x.kind==="event"&&x.text.includes("当前暂停的剧")));
 const historical=a.prepareShortTermContext(char.id,"checkphone",{...timebox,excludeTransient:true});
 assert(!historical.wbActivationContext.includes("当前暂停的剧"));
 assert(!historical.unifiedRecentItems.some(x=>x.kind==="event"&&x.text.includes("当前暂停的剧")));
 assert(historical.unifiedRecentItems.some(x=>x.kind==="event"&&x.text.includes("期限内评论")));
 delete global.__fixtureNetflixTransient;
 a.saveMomentPosts(data);
 console.log("PASS grouped Moments bounded by post/comment/like occurrence; historical context excludes live paused transient, normal path intact.");
 // A custom input filter could rely on the complete event: don't change its input.
 const regexes=[{rules:[{placement:[1],findRegex:"/NO_FIXTURE_MATCH/g",replaceString:"x"}]}];assert.equal(wire(a.buildPostMessages({...r.input,regexes})),wire(a.buildPostMessages({...stripSpans(r.input),regexes})));
 if(r.input.preset){const preset={...r.input.preset,prompt_order:r.input.preset.prompt_order.map(x=>["shortTermMemory","chatHistory"].includes(x.identifier)?{...x,enabled:false}:x)};
 const disabled=wire(a.buildPostMessages({...r.input,preset}));for(const post of data.slice(0,5))assert.equal(count(disabled,post.content),1);assert(!disabled.includes(data[5].content));}
 // Disabling the source or clipping it must never remove the only full copy.
 a.saveMemoryConfig({...mem,shortTermAllowedSources:{...mem.shortTermAllowedSources,moments:false}});
 let input=(await resolve("post")).input;assert(!input.unifiedRecentItems.some(x=>x.sourceApp==="moments"));assert.equal(count(wire(a.buildPostMessages(input)),p.content),1);
 a.saveMemoryConfig({...mem,shortTermTokenBudget:90});input=(await resolve("post")).input;assert(input.unifiedRecentItems.every(x=>!x.momentBodySpans));assert.equal(count(wire(a.buildPostMessages(input)),p.content),1);
 assert.equal(requests.length,0);await a.triggerAIPost(char.id);
 assert.equal(requests.length,1);assert(a.loadPendingReactions().some(x=>x.type==="prepared_npc"));
 console.log("PASS source identity, edited versions, unchanged metadata/visibility, disabled/clipped inputs, merged tasks, actual provider payload; 1 mocked request, no network.");
})().catch(e=>{console.error(e);process.exitCode=1});
