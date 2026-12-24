// Scoped paint regression for completed payment cards (not their detail modal).
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),ts=require("typescript"),postcss=require("postcss");
const {JSDOM}=require("jsdom");
const root=path.resolve(__dirname,".."),read=f=>fs.readFileSync(path.join(root,f),"utf8");
const load=file=>{
 const m={exports:{}};
 new Function("module","exports","require",ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports,()=>({}));
 return m.exports;
};
const {readKakaoQuoteSkin}=load("lib/chat-quote-preview.ts");
const {BUILTIN_CHAT_CSS_SCHEMES:skins}=load("lib/builtin-chat-css.ts");
const shared=postcss.parse(read("styles/chat-shared-cards.css"));
const native=postcss.parse(read("styles/components.css"));
const roomSource=read("components/chat/chat-room.tsx");
assert.match(roomSource,/data-chat-kakao-skin=\{kakaoQuoteSkin \|\| undefined\}/);
assert.match(roomSource,/setKakaoQuoteSkin\(readKakaoQuoteSkin\(room\)\)/);
const source=read("components/chat/message-bubble.tsx");
assert.match(source,/isReceived \? "bg-opened-gradient" : "bg-transfer-gradient"/);
assert.match(source,/isDeclined\s*\? "bg-declined-gradient"/);
assert.match(source,/data-payment-resolved=\{isReceived \|\| isDeclined \? "true" : "false"\}/);
assert.match(source,/data-payment-resolved=\{isDone \? "true" : "false"\}/);
assert.match(source,/data-payment-resolved=\{isPaid \|\| isDeclined \? "true" : "false"\}/);
const rules=[];shared.walkRules(r=>{if(r.selector.includes("data-payment-resolved"))rules.push(r);});
assert.equal(rules.length,4);
for(const r of rules)assert.match(r.selector,/\.chat-room-wrapper:is\(\[data-chat-kakao-skin="flat"\],\[data-chat-kakao-skin="glass"\]\)/);
const gradient=sel=>{let value;native.walkRules(sel,r=>{value=r.nodes.find(n=>n.prop==="background")?.value});return value;};
assert.match(gradient(".bg-opened-gradient"),/#d4a44a.*#c49636/);
assert.match(gradient(".bg-declined-gradient"),/#b0b0b0.*#9a9a9a/);
assert.match(gradient(".bg-transfer-gradient"),/var\(--c-transfer-gold\).*var\(--c-transfer\)/);
const allCards=["transfer","red-packet","payment-request"].flatMap(kind=>
 [["received","opened","true"],["declined","declined","true"],["pending","transfer","false"]].map(([status,token,resolved])=>
 `<div class="chat-${kind}-card" data-payment-resolved="${resolved}" data-status="${status}"><div class="chat-${kind}-body bg-${token}-gradient">金额</div></div>`)).join("");
const legacyFlags=skin=>{
 const out=new Map();postcss.parse(skin.css).walkDecls(/^--ii-kkt-(chat-header|flat-quote)$/,d=>out.set(d.prop,d.value));
 return [...out].map(([p,v])=>p+":"+v).join(";");
};
let checks=0;
for(const theme of ["light","dark"]){
 const dom=new JSDOM('<style>'+rules.map(r=>r.toString()).join("\n")+'\n.custom .chat-transfer-body,.custom .chat-red-packet-body,.custom .chat-payment-request-body {background:#e9a7c4!important}</style><main class="chat-app" data-chat-theme="'+theme+'"><div id="native" class="chat-room-wrapper" data-ii-kkt-style="glass">'+allCards+'</div><div id="custom" class="chat-room-wrapper custom" data-ii-kkt-style="flat">'+allCards+'</div>'+skins.map(s=>'<div id="'+(s.id.endsWith("single")?"glass":"flat")+'" class="chat-room-wrapper" style="'+legacyFlags(s)+'">'+allCards+'</div>').join("")+'</main>');
 const doc=dom.window.document;global.getComputedStyle=dom.window.getComputedStyle.bind(dom.window);
 for(const kind of ["glass","flat"]){
  const host=doc.getElementById(kind);
  const marker=readKakaoQuoteSkin(host);
  assert.equal(marker,kind);assert.equal(host.hasAttribute("data-ii-kkt-style"),false,"actual saved CSS works without key plugin");
  host.setAttribute("data-chat-kakao-skin",marker);
 }
 const expected=theme==="dark"?"#3b3b3e":"#d3d3d5";
 for(const mode of ["native","custom","glass","flat"]){
  const host=doc.getElementById(mode),skinned=mode==="glass"||mode==="flat";
  for(const card of host.querySelectorAll("[data-payment-resolved]")){
   const body=card.firstElementChild,resolved=card.dataset.paymentResolved==="true";
   const matching=rules.filter(r=>body.matches(r.selector));
   if(skinned&&resolved){
    assert.equal(matching.at(-1).nodes.find(d=>d.prop==="background").value,expected);
    assert.equal(matching.at(-1).nodes.find(d=>d.prop==="color").value,theme==="dark"?"#aaaab0":"#727278");
    assert.equal(rules.filter(r=>card.matches(r.selector)).at(-1).nodes.find(d=>d.prop==="--ii-money-header").value,expected);
   }else{
    assert.equal(matching.length,0);assert.equal(rules.some(r=>card.matches(r.selector)),false);
    if(mode==="custom")assert.equal(getComputedStyle(body).backgroundColor,"rgb(233, 167, 196)","non-Kakao custom explicit paint survives");
   }
   checks++;
  }
 }
 // Live removal of actual CSS removes marker eligibility even if stale plugin attribute remains.
 const host=doc.getElementById("glass");host.removeAttribute("style");host.setAttribute("data-ii-kkt-style","glass");
 assert.equal(readKakaoQuoteSkin(host),null);host.removeAttribute("data-chat-kakao-skin");
 for(const body of host.querySelectorAll("[data-payment-resolved]>*"))assert.equal(rules.some(r=>body.matches(r.selector)),false);
 dom.window.close();
}
console.log("PASS completed payment card skin isolation: "+checks+" day/night transfer/packet/payment request cases, actual old CSS marker, stale plugin marker, custom color and untouched native gradients");
