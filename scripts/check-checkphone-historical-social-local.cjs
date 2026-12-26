const assert=require("node:assert/strict"),fs=require("node:fs"),ts=require("typescript");
function load(file, imports={}) {
  const exports={};
  const js=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  new Function("exports","require",js)(exports,id=>{assert.ok(id in imports,id);return imports[id]});
  return exports;
}
const dates=load("lib/checkphone-record-date.ts"), historical=load(process.env.HISTORICAL_MODULE||"lib/checkphone-historical-run.ts",{"./checkphone-record-date":dates});
const allowed=name=>typeof name==="string"&&!!name.trim()&&!["真实用户","真实角色","机主","真实账号"].includes(name);
const policy={allowNpcName:allowed,allowGroupName:n=>allowed(n)&&n!=="真实群",isOwnerName:n=>n==="机主"};
const period={start:"2026-11-01",end:"2026-11-30"},day="2026-11-10",before="2026-10-31",later="2026-12-01";
function snap(payload){return {payload,updatedAt:"2026-12-05T10:00:00+08:00"}}
const append=(app,old,input)=>historical.appendCheckPhoneHistoricalRun(app,old?snap(old):null,input,period,policy);
const message=(id,text,timeLabel=day,direction="incoming",authorLabel="")=>({id,text,timeLabel,direction,authorLabel});
const thread=(id,name,messages,tagLabel="同事")=>({id,name,messages,preview:messages.at(-1)?.text,timeLabel:messages.at(-1)?.timeLabel,tagLabel,pinned:true,muted:true});
const contact=(id,name,note="纸艺社认识的同事",recentLabel=day)=>({id,name,tagLabel:"同事",note,relationLabel:"朋友",recentLabel});
const comment=(id,authorLabel,timeLabel=day,text=id,replyToLabel)=>({id,authorLabel,timeLabel,text,replyToLabel});
const moment=(id,authorLabel,timeLabel=day,body=id,comments=[])=>({id,authorLabel,timeLabel,body,comments,authorAccent:"朋友",mediaLabel:"照片",photoDescription:"纸艺展览",likeCountLabel:"5 赞",commentCountLabel:"3 评论"});
const oldChat={contacts:[contact("kept","旧好友","不能覆盖"),{...contact("blank","待补好友",""),tagLabel:"补充会话",relationLabel:""}],
  conversations:[thread("real_conv_user","真实用户",[message("real:msg","实际")]),thread("old","纸艺朋友",[message("one","嗯",day+" 08:00")])],groups:[],
  momentsFeed:[moment("real_moment_1","真实角色",day,"真实内容")],
  verifiedContactNotes:[{key:"old",note:"现有备注"},{key:"blank",note:""}]};
const inChat={contacts:[contact("new","新好友"),contact("same","旧好友","不应覆盖"),contact("fill","待补好友","完整关系备注"),
  contact("blocked","真实用户"),contact("native:fake","其他人"),contact("future","未来好友","未来",later)],
  verifiedContactNotes:[{key:"old",note:"不能覆盖旧"},{key:"blank",note:"补充"},{key:"new",note:"新增"}],
  conversations:[thread("same-name","纸艺朋友",[message("dup","嗯",day+" 08:00"),message("two","嗯",day+" 09:00"),message("out","后来的",later),message("native:fake","伪造"),message("three","有日期",day)])],
  groups:[],momentsFeed:[moment("fresh","纸艺好友",day+" 12:00","纸艺展",[comment("early","同事",day+" 11:00"),comment("ok","同事",day+" 13:00","评论"),comment("ok2","机主",day+" 14:00","回复","同事"),comment("bad","真实用户",day+" 15:00"),comment("future","同事",later),comment("unlinked","同事",day+" 16:00","评论2","真实用户")])]};
inChat.momentsFeed.push(moment("fake","真实角色",day,"真实内容",[comment("f","新NPC")]),moment("outside","新NPC",before));
const baseline=JSON.stringify(oldChat),q=append("chat",oldChat,inChat);
assert.equal(JSON.stringify(oldChat),baseline);
const payload=q.payload;
assert.equal(payload.conversations[0],oldChat.conversations[0]);
assert.equal(payload.conversations[1].tagLabel,"同事");
assert.deepEqual(payload.conversations[1].messages.map(m=>m.text),["有日期","嗯","嗯"]);
assert.deepEqual(payload.conversations[1].messages.map(m=>m.timeLabel),[day,day+" 08:00",day+" 09:00"]);
assert.equal(payload.contacts.find(r=>r.name==="旧好友").note,"不能覆盖");
assert.equal(payload.contacts.find(r=>r.name==="待补好友").relationLabel,"朋友");
assert.equal(payload.contacts.find(r=>r.name==="待补好友").note,"完整关系备注");
assert.deepEqual(payload.contacts.map(r=>r.name),["旧好友","待补好友","新好友"]);
assert.deepEqual(payload.verifiedContactNotes,[{key:"old",note:"现有备注"},{key:"blank",note:"补充"},{key:"new",note:"新增"}]);
assert.equal(payload.momentsFeed.length,2);
const local=payload.momentsFeed.find(r=>r.authorLabel==="纸艺好友");
assert.equal(local.timeLabel,day+" 12:00");
assert.equal(local.comments.length,3);
assert.equal(local.comments[1].replyToLabel,"同事");
assert.equal(local.comments[2].replyToLabel,undefined);
assert.equal(local.commentCountLabel,"3 评论");
assert.equal(payload.momentsFeed.find(r=>r.authorLabel==="真实角色"),oldChat.momentsFeed[0]);
assert.equal(append("chat",payload,inChat).added,0);
const more=append("chat",payload,{momentsFeed:[moment("same","纸艺好友",day+" 12:00","纸艺展",[comment("later","同事",day+" 17:00","新评论")])]});
assert.equal(more.added,1);assert.equal(more.payload.momentsFeed.find(r=>r.id===local.id).comments.length,4);
const sms=(id,sender,kind,messages)=>({id,sender,kind,messages,preview:messages.at(-1)?.text,timeLabel:messages.at(-1)?.timeLabel,muted:true,unread:true});
const oldSms={threads:[sms("old","商家","私人事务",[message("existing","原有短信",day+" 12:00")]),sms("sms:real","真实用户","personal",[message("native:x","真实")])]};
const inSms={threads:[sms("new","商家","物流通知",[message("s","包裹已到",day+" 10:00")]),sms("add","商家","personal",[message("a","你好",day+" 13:00")]),
  sms("otp","某平台","验证码",[message("ot","历史验证码 123456 已失效",day+" 08:00")]),sms("payment","某银行","银行通知",[message("bank","虚拟消费支付成功",day+" 20:00")]),sms("fake","真实用户","系统服务",[message("f","不得伪造")])]};
const smsOut=append("messages",oldSms,inSms);
assert.equal(smsOut.added,4);
assert.equal(smsOut.payload.threads[0].kind,"私人事务");assert.equal(smsOut.payload.threads[0].messages.length,2);
assert.equal(smsOut.payload.threads[1],oldSms.threads[1]);
assert.deepEqual(smsOut.payload.threads.slice(2).map(r=>r.kind),["物流通知","验证码","银行通知"]);
assert.equal(append("messages",smsOut.payload,inSms).added,0);
const tg=(id,title,kind,messages)=>({id,title,kind,messages,unreadCount:3,pinned:true,muted:true,online:true,lastStatus:"read",isBot:true,verified:true,handle:"@virtual",about:"虚拟社团",avatarLabel:"图"});
const tm=(id,authorName,createdAt,text,messageType="text",extra={})=>({id,authorName,createdAt,text,messageType,direction:"incoming",...extra});
const tgNew={threads:[tg("new","纸艺社","direct",[tm("voice","纸艺社",day+" 11:00","","voice",{voiceDuration:"1:03",voiceTranscript:"纸艺课程"}),
 tm("text","纸艺社",day+" 12:00","有文本","text",{replyTitle:"课",replyText:"之前内容"}),tm("invalid","真实角色",later,"不合法")].slice(0,2)),
 tg("forged","真实角色","direct",[tm("x","真实角色",day,"伪造")])]};
const r=append("telegram",null,tgNew);
assert.equal(r.added,2);
const t=r.payload.threads[0];assert.equal(t.isBot,true);assert.equal(t.verified,true);assert.equal(t.about,"虚拟社团");assert.equal(t.messages[0].voiceTranscript,"纸艺课程");assert.equal(t.messages[1].replyText,"之前内容");assert.equal(t.online,true);
assert.equal(append("telegram",r.payload,tgNew).added,0);
console.log("PASS local rich historical chat contacts and verified notes, Moments/comment chronology and protected native rows, full SMS types, Telegram voice/reply metadata, precise timestamp and dedup");
