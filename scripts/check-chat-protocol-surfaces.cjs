// Actual parser/control functions; synthetic chat data and local fixture KV only.
const assert=require("node:assert/strict"),{buildSync}=require("esbuild");
require("fake-indexeddb/auto");
const {JSDOM}=require("jsdom");
const dom=new JSDOM("<main></main>",{url:"https://fixture.invalid"});
for(const key of ["window","document","localStorage","CustomEvent","StorageEvent","Event"])global[key]=key==="window"?dom.window:dom.window[key];
window.indexedDB=indexedDB;
const fixture=String.raw`
export {hydrateKvDb} from "./lib/kv-db";
export {hydrateSettingsDb} from "./lib/settings-db";
export {hydrateChatStorage,saveChatSessions,loadChatMessages,pushChatMessage} from "./lib/chat-storage";
export {saveCharacters} from "./lib/character-storage";
export {readAvatarDecisionMarkers,inferAvatarDecisionFromReply,applyWithProtectedAvatarDecisionMarkers} from "./lib/chat-avatar-intent";
export {parseActionTags} from "./lib/action-parser";
export {parseAIResponse} from "./lib/rich-message-parser";
export {parseToolCalls,parseToolFetches} from "./lib/tool-executor";
export {extractTextToolDirectiveText} from "./lib/text-tool-protocol";
export {applyPhoneControl,phoneAccess} from "./lib/checkphone-access";
export {applyCityPasswordControl,cityPassword} from "./lib/icity-access";
export {extractInspectionIntent,inspectionRequests,saveInspectionPermission} from "./lib/phone-inspection-settings";
export {extractFollowUpIntent,takeFollowUpIntent} from "./lib/follow-up-intent";
export {replyQuoteDirective,restoreMissingReplyQuoteDirectives,reuseEditedQuoteMetadata} from "./lib/chat-reply-quote";
export {createChatReplyFilter,readCompleteChatReply} from "./lib/chat-reply-filter";
export {stripOnlineThinkingTag,extractOnlineThinkingTag} from "./lib/chat-engine";
`;
const built=buildSync({stdin:{contents:fixture,resolveDir:process.cwd()},bundle:true,platform:"node",format:"cjs",write:false,jsx:"automatic"});
const mod={exports:{}};new Function("require","module","exports",built.outputFiles[0].text)(require,mod,mod.exports);const a=mod.exports;
(async()=>{
 await a.hydrateKvDb();
 // Genuine quote preview survives the rich pre-control pipeline verbatim.
 for(const [preview,body] of [
   ["他说【给用户备注:小狗】","我只是引用。"],
   ["[接受头像推荐]","我没有同意。"],
   ["[拒绝头像推荐]","我只是引用。"],
   ["[邀请见面]","我只是引用。"],
   ["[好感度] 99","我只是引用。"],
   ["写到 APP 说明【接受头像推荐】","我只是引用。"]
 ]) {
   const raw="[引用:"+preview+"]"+body;
   const parsed=a.parseAIResponse(raw,[]);
   assert.equal(parsed.characterRemarkForUser,undefined);assert.equal(parsed.freshStateValues.length,0);
   assert.equal(parsed.parts.length,1);assert.equal(parsed.parts[0].mediaType,"quote");
   assert.equal(parsed.parts[0].mediaData.quotePreview,preview);assert.equal(parsed.parts[0].content,body);
   assert.deepEqual(a.readAvatarDecisionMarkers(raw),{accepted:false,declined:false});
   assert.equal(a.inferAvatarDecisionFromReply(raw),null);
 }
 const realRemark=a.parseAIResponse("[引用:他说【给用户备注:小狗】]我只是引用。\n\n[给用户备注:新的名字]",[]);
 assert.equal(realRemark.characterRemarkForUser,"新的名字");
 assert.equal(realRemark.parts[0].mediaData.quotePreview,"他说【给用户备注:小狗】");
 assert.equal(a.parseAIResponse("[接受头像推荐]",[]).parts[0].content,"我换上了你推荐的头像。");
 assert.equal(a.parseAIResponse("[拒绝头像推荐]",[]).parts[0].content,"我想继续使用现在的头像。");
 const onlyLiteral="[引用:[接受头像推荐]]仅作引用。";
 assert.equal(a.applyWithProtectedAvatarDecisionMarkers(onlyLiteral,t=>t.replace("[接受头像推荐]","")),onlyLiteral.replace("[接受头像推荐]",""));
 assert.equal(a.applyWithProtectedAvatarDecisionMarkers("[接受头像推荐]",t=>t.replace("[接受头像推荐]","")),"[接受头像推荐]");
 // Exercise actual durable message-storage side effect, not just the parser.
 await a.hydrateSettingsDb();await a.hydrateChatStorage();
 const stamp=new Date().toISOString(),avatarIds=["literal","accept","decline"];
 a.saveCharacters(avatarIds.map(id=>({id:"avatar-"+id,name:"样本-"+id,avatar:null,persona:"",createdAt:stamp,updatedAt:stamp})));
 a.saveChatSessions(avatarIds.map(id=>({id:"avatar-session-"+id,contactId:"avatar-"+id,name:"样本-"+id,isGroup:false,createdAt:stamp,updatedAt:stamp})));
 for(const id of avatarIds){
    const sid="avatar-session-"+id;
    const original=a.pushChatMessage({sessionId:sid,role:"user",content:"",mediaType:"image",mediaUrl:"data:image/png;base64,AA==",
        mediaData:{avatarRecommendationForCharacterId:"avatar-"+id,avatarRecommendationStatus:"pending",avatarRecommendationTargetPlatform:"chat"}});
    const raw=id==="literal"?"[引用:[接受头像推荐]]我只是引用。":id==="accept"?"[接受头像推荐]":"[拒绝头像推荐]";
    const p=a.parseAIResponse(raw,[]).parts[0];
    a.pushChatMessage({sessionId:sid,role:"assistant",content:p.content,mediaType:p.mediaType,mediaData:p.mediaData,rawResponseText:raw});
    assert.equal(a.loadChatMessages(sid).find(m=>m.id===original.id).mediaData.avatarRecommendationStatus,
      id==="literal"?"pending":id==="accept"?"accepted":"declined");
 }
 const owner="fixture",session="fixture-session";
 const action="[朋友圈]旧示例[/朋友圈]",message='[消息 "朋友"]示例[/消息]';
 const invite="[邀请见面]时间=明天[/邀请见面]";
 const tool='[执行动作:天气({"city":"北京"})]',fetch='[获取指令:天气]';
 const phone='<phone-access action="change" password="5678"/>',city='<icity-access action="change" password="5678"/>';
 const inspect='<phone_check request="true"/>',follow='<followup seconds="120"/>';
 const remarks="[给用户备注:不要真的改]",avatar="[接受头像推荐]";
 const protocol=[action,message,invite,tool,fetch,phone,city,inspect,follow,remarks,avatar].join("\n");
 const status="[状态栏]\n心情=平静\n未来计划="+protocol+"\n[/状态栏]";
 const inner="[内心]未来计划="+protocol+"[/内心]";
 a.saveInspectionPermission(owner,{proactive:true});
 const originalPhone=a.phoneAccess(owner).password,originalCity=a.cityPassword(owner).password;
 for(const literal of [status,inner,`\`\`\`text\n${protocol}\n\`\`\``,"<pre>"+protocol+"</pre>",protocol.split("\n").map(line=>"> "+line).join("\n"),"“"+action+"”","[状态栏]未闭合\n"+protocol]){
  const raw="你好。\n"+literal;
  assert.equal(a.parseActionTags(raw).actions.length,0);
  assert.equal(a.parseToolCalls(raw).toolCalls.length,0);
  assert.equal(a.parseToolFetches(raw).length,0);
  assert.equal(a.extractTextToolDirectiveText(raw),"");
  assert.equal(a.applyPhoneControl(owner,raw),raw);
  assert.equal(a.applyCityPasswordControl(owner,raw),raw);
  assert.equal(a.extractInspectionIntent(owner,session,raw),raw);
  assert.equal(a.extractFollowUpIntent(session,raw),raw);
  assert.equal(a.takeFollowUpIntent(session),undefined);
  const rich=a.parseAIResponse(raw,[]);
  assert(!rich.parts.some(p=>p.mediaType));
  assert.equal(rich.characterRemarkForUser,undefined);
 }
 assert.equal(a.phoneAccess(owner).password,originalPhone);assert.equal(a.cityPassword(owner).password,originalCity);assert.equal(a.inspectionRequests().length,0);
 for(const tagged of ["<think>"+phone+"</think>","<思考>"+phone+"</思考>"]){
   assert.equal(a.applyPhoneControl(owner,tagged,true,"思考"),tagged);
 }
 assert.equal(a.stripOnlineThinkingTag("<think>推理</think>正文","thinking"),"正文");
 assert.equal(a.stripOnlineThinkingTag("<thought>推理</thought>正文","thinking"),"正文");
 const taggedExample="[状态栏]内容=<think>示例</think>[/状态栏]\n“<think>字面例子</think>”\n<思考>真实分析</思考>\n正文";
 assert.equal(a.extractOnlineThinkingTag(taggedExample,"思考"),"真实分析");
 assert.equal(a.stripOnlineThinkingTag(taggedExample,"思考"),taggedExample.replace("<思考>真实分析</思考>",""));
 assert.equal(a.extractOnlineThinkingTag("[状态栏]内容=<think>示例</think>[/状态栏]\n“<think>字面例子</think>”\n<thought>真实分析</thought>\n正文","thinking"),"真实分析");

 assert.equal(a.phoneAccess(owner).password,originalPhone);
 // A quoted protocol-looking JSON value is data, not a second action,
 // and replacing it must preserve JSON string delimiters.
 const profile='[资料更新 "chat"]{"displayName":"[小猫]"}[/资料更新]';
 const profileAction=a.parseActionTags(profile);
 assert.equal(profileAction.actions.length,1);assert.equal(profileAction.actions[0].content,'{"displayName":"[小猫]"}');
 const nested='[消息 "朋友"]'+status+"你好。[/消息]";
 const send=a.parseActionTags(nested);assert.equal(send.actions.length,1);assert.equal(send.actions[0].type,"消息");assert.equal(send.actions[0].content,status+"你好。");
 const rendered=a.parseAIResponse(send.actions[0].content,[]);assert.match(rendered.statusPanel,/暂未|未来计划/);assert(rendered.statusPanel.includes(protocol));assert.deepEqual(rendered.parts.map(p=>p.content),["你好。"]);
 const mixed=status+"\n"+inner+"\n"+action+"\n"+tool+"\n"+fetch;
 assert.equal(a.parseActionTags(mixed).actions.length,1);
 assert.equal(a.parseToolCalls(mixed).toolCalls.length,1);assert.equal(a.parseToolFetches(mixed).length,1);
 assert.equal(a.extractTextToolDirectiveText(mixed),tool+"\n"+fetch); // actual top-level directive text, not display examples
 assert.equal(a.parseAIResponse(status+"\n"+invite,[]).parts.filter(p=>p.mediaType==="meeting_invite").length,1);
 assert.equal(a.applyPhoneControl(owner,status+"\n"+phone+"\n"+city),status+"\n\n");
 assert.equal(a.phoneAccess(owner).password,"5678");assert.equal(a.cityPassword(owner).password,"5678");
 assert.equal(a.extractInspectionIntent(owner,session,inspect),"");assert.equal(a.inspectionRequests().length,1);
 assert.equal(a.extractFollowUpIntent(session,follow),"");assert(Number.isFinite(a.takeFollowUpIntent(session)));
 for(const preview of ["[图片]","[语音] 12秒","[表情包] 点头","[转账] ￥12","[语音通话]","[文件] 资料","[自定义应用] 内容","[消息已撤回]"]){
  const part={role:"assistant",content:"知道了。",mediaType:"quote",mediaData:{quotePreview:preview,quoteMessageId:"id1",quoteRole:"user"}};
  const marker=a.replyQuoteDirective(part);assert(marker);
  const parsed=a.parseAIResponse(marker,[]).parts[0];assert.equal(parsed.mediaData.quotePreview,preview);assert.equal(parsed.content,part.content);
  assert.equal(a.reuseEditedQuoteMetadata([parsed],[part])[0].mediaData.quoteMessageId,"id1");
  assert.equal(a.restoreMissingReplyQuoteDirectives(part.content,[part]),marker);
 }
 // Same complete proof, no arbitrary minimum on spoken chat rows.
 const display="[状态栏]\n心情=平静\n地点=家里\n[/状态栏]";
 for(const body of ["你好。\n\n晚安。","[表情包:早点睡]","我到了。"]){
  const prefix=["重看当前指令和上下文：","1. 本轮任务：【角色主动联系任务】","2. 时间：2030年1月1日18:00","3. 硬规则：","检查状态栏要求：","Let’s count chunk sizes:","Chunk 1:","```text",display,"```","Chunk 2:","```text",body,"```"].join("\n")+"\n";
  const answer=display+"\n\n"+body,raw=prefix+"Let’s invoke append_chunk sequentially in this response.\n"+answer;
  for(const size of [1,9,raw.length]) {
   const f=a.createChatReplyFilter(true,"custom",true,undefined,true);let visible="";for(let i=0;i<raw.length;i+=size)visible+=f.push(raw.slice(i,i+size));visible+=f.flush();
   assert.equal(f.replacement??visible,answer);assert.equal(f.recoveredDraft,prefix);
  }
  assert.equal(a.readCompleteChatReply(raw,"custom").text,answer);
 }
 console.log("PASS action, tool, rich, XML control, thought and quote surfaces; short/media exact rehearsal; legitimate nested message and top-level protocols");
 dom.window.close();process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
