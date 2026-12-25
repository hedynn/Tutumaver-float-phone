// Actual bundled personal worker with fake Supabase + provider. Never sends network traffic.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {schemaNames,schemaAnswer,schemaPlan,contextNames,proactivePrefix,proactiveRaw,plannedAnswer,plannedFencedDraft,plannedCountedDraft,positiveHandoff}=require('./chat-planned-rehearsal-fixtures.cjs');
let handler;
global.Deno={serve:fn=>{handler=fn},env:{get:k=>({SUPABASE_URL:"https://db.invalid",SUPABASE_SERVICE_ROLE_KEY:"test-only"})[k]}};
delete global.EdgeRuntime;
const panel='[状态栏]\n心情=平静\n想法=还没打电话\n[/状态栏]';
const invite='[我发起了语音通话]';
const label="test-actor";
const json=x=>new Response(JSON.stringify(x),{headers:{"content-type":"application/json"}});
let requestCount=0,posts=[],pushes=[],finished=[],subscriptionResult=true,jobKind="reply_bailout",triggerKey="reply:test",subs=[{endpoint:"shell:test",p256dh:"",auth:""}],fixture,payload;
async function encrypt(value){
 const enc=new TextEncoder(),keyBytes=await crypto.subtle.digest("SHA-256",enc.encode("fixture-key:push-job-v1"));
 const key=await crypto.subtle.importKey("raw",keyBytes,"AES-GCM",false,["encrypt"]),iv=crypto.getRandomValues(new Uint8Array(12));
 const bytes=Buffer.from(await crypto.subtle.encrypt({name:"AES-GCM",iv},key,enc.encode(JSON.stringify(value))));
 return {v:1,iv:Buffer.from(iv).toString("base64"),tag:bytes.subarray(-16).toString("base64"),ct:bytes.subarray(0,-16).toString("base64")};
}
global.fetch=async(url,init={})=>{
 const u=String(url),method=init.method||"GET",body=init.body?JSON.parse(init.body):null;
 if(u==="https://provider.invalid/chat"){requestCount++;return json(fixture);}
 if(u.includes("push_server_config")&&u.includes("cron_secret"))return json([{cron_secret:"fixture-token",payload_key:"fixture-key"}]);
 if(u.includes("push_server_config")&&u.includes("vapid_public_key"))return json([]);
 if(u.includes("push_jobs")&&method==="PATCH"&&u.includes("status=eq.pending"))return json([{id:"job-fixture",user_id:"owner-fixture",trigger_key:triggerKey,kind:jobKind,payload}]);
 if(u.includes("push_jobs")&&method==="PATCH"){if(body.status)finished.push(body);return json([]);}
 if(u.includes("push_jobs")&&u.includes("status=eq.running"))return json([{id:"job-fixture"}]);
 if(u.includes("push_subscriptions?user_id=eq.owner-fixture"))return subscriptionResult?json(subs):new Response("fail",{status:500});
 if(u.includes("push_outbox")&&method==="GET")return json([]);
 if(u.endsWith("/push_outbox")&&method==="POST"){posts.push(body[0]);return json([]);}
 if(u.endsWith("/realtime/v1/api/broadcast")){pushes.push(body.messages[0].payload);return json({ok:true});}
 throw Error("unexpected synthetic route "+u);
};
(async()=>{
 await import(pathToFileURL(path.resolve("public/ai-phone-push/push-generate.mjs")));
 assert(handler);
 const run=async(content,mode="custom",kind="openai-compatible",replyThinkingTag,schema)=>{
  payload=await encrypt({request:{url:"https://provider.invalid/chat",headers:{},body:{model:"test"},providerKind:kind},
      notify:{title:label,url:"/"},merge:{sessionId:"session-fixture",replyStatusMode:mode,replyThinkingTag,...schema}});
  fixture=kind==="gemini"?{candidates:[{content:{parts:[{thought:true,text:"单独推理"},{text:content}]}}]}:
    kind==="anthropic"?{content:[{type:"thinking",thinking:"单独推理"},{type:"text",text:content}]}:
    {choices:[{message:{content,reasoning_content:"单独推理"}}]};
  requestCount=0;posts=[];pushes=[];finished=[];
  await handler(new Request("https://worker.invalid",{method:"POST",body:JSON.stringify({jobId:"job-fixture",token:"fixture-token"})}));
 };
 const formal=panel+"\n我到了。";
 const draft="Thinking process:\n别误发示例。\n"+invite+"\n\nFinal answer:\n"+formal;
 for(const kind of ["openai-compatible","gemini","anthropic"]){
   await run(draft,"custom",kind);assert.equal(requestCount,1);assert.equal(posts.length,1);
   assert.equal(posts[0].raw_text,formal);assert.equal(posts[0].meta.rawProviderText,draft);
   assert.match(posts[0].meta.recoveredDraftText,/Thinking process/);assert.equal(posts[0].meta.reasoningText,"单独推理");
   assert.deepEqual(pushes.map(p=>p.body),["我到了。"]);assert(!pushes.some(p=>p.kind==="call"));assert.equal(finished.at(-1).status,"done");
 }
 for(const kind of ["openai-compatible","gemini","anthropic"]){
   await run(schemaPlan+schemaAnswer,"custom",kind,undefined,{replyStatusFields:schemaNames,...contextNames});
   assert.equal(posts[0].raw_text,schemaAnswer);
   assert.equal(posts[0].meta.recoveredDraftText,schemaPlan);
   assert.equal(posts[0].meta.rawProviderText,schemaPlan+schemaAnswer);
   assert(!pushes.some(p=>p.kind==="call"));
   assert.doesNotMatch(pushes.map(p=>p.body).join("\n"),/状态栏：依次填写/);
 }
 for(const kind of ["openai-compatible","gemini","anthropic"]){
   jobKind="timed_task";triggerKey="idle:test:1";
   await run(proactiveRaw,"custom",kind,undefined,{replyStatusFields:schemaNames});
   assert.equal(posts[0].raw_text,schemaAnswer);assert.equal(posts[0].meta.recoveredDraftText,proactivePrefix);
   assert.equal(posts[0].meta.rawProviderText,proactiveRaw);assert.equal(requestCount,1);
 }
 for(const draft of [plannedFencedDraft,plannedCountedDraft]){
   const raw=draft+positiveHandoff+plannedAnswer;
   await run(raw,"custom","gemini");
   assert.equal(posts[0].raw_text,plannedAnswer);assert.equal(posts[0].meta.recoveredDraftText,draft+positiveHandoff);
   assert.equal(posts[0].meta.rawProviderText,raw);assert.equal(requestCount,1);
 }
 jobKind="reply_bailout";triggerKey="reply:test";
 for(const draft of [plannedFencedDraft,plannedCountedDraft]){
   const raw=draft+positiveHandoff+plannedAnswer;
   await run(raw,"custom","gemini");assert.equal(posts[0].meta.recoveredDraftText,undefined);
   assert.equal(posts[0].meta.rawProviderText,raw);
 }
 await run(proactiveRaw,"custom","gemini",undefined,{replyStatusFields:schemaNames});
 assert.equal(posts[0].meta.recoveredDraftText,undefined);assert.equal(posts[0].meta.rawProviderText,proactiveRaw);
 await run("<思考>"+invite+"</思考>"+formal,"custom","openai-compatible","思考");
 assert.equal(posts[0].raw_text,formal);assert.equal(posts[0].meta.reasoningText,invite);
 assert.equal(posts[0].meta.providerReasoningText,"单独推理");
 assert(!pushes.some(p=>p.kind==="call"));
 await run(formal,"custom","openai-compatible","思考");
 assert.equal(posts[0].meta.reasoningText,undefined);
 assert.equal(posts[0].meta.providerReasoningText,"单独推理");
 await run("Thinking process:\n"+invite);
 assert.equal(requestCount,1);assert.equal(posts.length,1);assert.equal(posts[0].meta.replyBoundaryUnresolved,true);assert.equal(pushes.length,0);
 await run("[状态栏]\n想法=示例"+invite+"\n[/状态栏]\n我到了。");
 assert.deepEqual(pushes.map(p=>p.body),["我到了。"]);assert(!pushes.some(p=>p.kind==="call"));
 await run(invite+"\n我到了。","off");assert.equal(pushes[0].kind,"call");assert.equal(posts[0].raw_text,"我到了。");
 await run("这里是代码示例。\n```text\n"+invite+"\n```\n"+"我到了。","off");
 assert(!pushes.some(p=>p.kind==="call"));
 subscriptionResult=false;await run(formal);assert.equal(requestCount,0);assert.equal(finished.at(-1).status,"failed");
 subscriptionResult=true;subs=[];await run(formal);assert.equal(requestCount,0);assert.equal(finished.at(-1).result_note,"no_subscription");
 console.log("PASS actual bundled worker: three providers, exact raw/reasoning, recovered reply, unresolved no push, nested controls inert, legitimate call, subscription guards");
})().catch(e=>{console.error(e,finished);process.exit(1)});
