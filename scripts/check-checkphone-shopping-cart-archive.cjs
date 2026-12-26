// Render the real local inspection shopping page. No network, checkout or persistence writes.
const assert=require("node:assert/strict"),fs=require("node:fs"),ts=require("typescript"),React=require("react");
const {JSDOM}=require("jsdom");
const dom=new JSDOM("<div id='root'></div>",{url:"https://fixture.invalid"});
for(const key of ["window","document","HTMLElement","Event","MouseEvent"])global[key]=dom.window[key]||dom.window;
global.IS_REACT_ACT_ENVIRONMENT=true;
const {createRoot}=require("react-dom/client"),{act}=React;
function load(path,inject={}){
 const out={exports:{}};
 const compiled=ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 new Function("require","module","exports",compiled)(id=>id in inject?inject[id]:require(id),out,out.exports);
 return out.exports;
}
const date=load("lib/checkphone-record-date.ts");
const product=(id,title,priceLabel,quantityLabel,archive)=>Object.freeze({id,title,merchantLabel:"店铺",priceLabel,quantityLabel,tagLabel:"商品",subtitle:"简介",detail:"商品描述",previewIcon:"📦",tone:"ivory",...(archive?{historicalCartArchive:true}:{})});
const live=product("live","当下商品","¥20","× 2"),archived=product("archive","历史商品","¥900","× 7",true);
let snapshot,protectedRows=[];
const {CheckPhoneShoppingPage}=load("components/checkphone/checkphone-shopping-page.tsx",{
 "@/lib/checkphone-record-date":date,
 "./checkphone-history":{usePhoneHistory:()=>({row:(section,row,button)=>{protectedRows.push([section,row.id]);return button;},panel:null})},
 "@/lib/checkphone-refresh-tracker":{useCheckPhoneRefresh:()=>[false,()=>{}]},
 "@/components/checkphone/checkphone-bilingual-text":{CheckPhoneBilingualText:({text})=>text,normalizeCheckPhoneText:raw=>raw},
 "@/components/checkphone/checkphone-debug-error-card":{},"@/components/ui":{},"@/lib/checkphone-engine":{},
 "@/lib/checkphone-bilingual-display":{splitCheckPhoneBilingualDisplay:()=>null},
 "@/lib/checkphone-storage":{loadPhoneSnapshot:async()=>snapshot,savePhoneSnapshot:()=>assert.fail("unexpected write"),clearPhoneSnapshot:()=>assert.fail("unexpected clear")},
});
const currentId="c:shopping";
const now="2026-12-25T00:00:00Z";
const mkSnapshot=cartItems=>Object.freeze({id:currentId,characterId:"c",appId:"shopping",payload:Object.freeze({cartItems:Object.freeze(cartItems),orders:[],recommendations:[],recentlyViewed:[],savedItems:[],stats:{pendingCount:0,cartCount:cartItems.length,savedCount:0}}),updatedAt:now,generatedAt:now});
const tab=()=>[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Cart");
const totals=()=>["Order Amount","Discount","Total Payment"].map(label=>[...document.querySelectorAll("span")].find(x=>x.textContent===label)?.nextElementSibling?.textContent);
const checkout=()=>[...document.querySelectorAll("button")].filter(b=>b.textContent==="Checkout");
const archiveSection=()=>document.querySelector("section[aria-label='历史购物车']");
async function render(cartItems){
 snapshot=mkSnapshot(cartItems);protectedRows=[];
 const node=document.createElement("div");document.body.appendChild(node);const root=createRoot(node);
 await act(async()=>root.render(React.createElement(CheckPhoneShoppingPage,{character:{id:"c"},onBack:()=>{}})));
 await act(async()=>tab().click());
 return {cleanup:async()=>{await act(async()=>root.unmount());node.remove();}};
}
(async()=>{
 let mounted=await render([live]);
 const alone=totals();assert.equal(alone[0],"¥40");assert.equal(checkout().length,1);assert.equal(archiveSection(),null);
 await mounted.cleanup();
 mounted=await render([live,archived]);
 assert.deepEqual(totals(),alone,"archived price, quantity and ID must not change current amount or discount seed");
 assert.equal(checkout().length,1);assert.equal(archiveSection().querySelectorAll("button").length,1);
 assert(archiveSection().textContent.includes("历史商品"));assert(archiveSection().textContent.includes("× 7"));
 assert(![...archiveSection().querySelectorAll("span")].some(s=>s.textContent.trim()==="+"||s.textContent.trim()==="-"));
 assert(protectedRows.some(([section,id])=>section==="cartItems"&&id==="archive"),"historical row must remain under generated-content management");
 const row=archiveSection().querySelector("button");await act(async()=>row.click());
 assert(document.body.textContent.includes("商品描述"),"historical product detail remains accessible");
 assert.deepEqual(snapshot.payload.cartItems,[live,archived]);
 await mounted.cleanup();
 mounted=await render([archived]);
 assert.equal(checkout().length,0);assert.deepEqual(totals(),[undefined,undefined,undefined]);assert(archiveSection().textContent.includes("历史商品"));
 await mounted.cleanup();
 console.log("PASS read-only recalled cart section: excluded from current totals and discount seed, archive-only no checkout, detail and management accessible.");
})().catch(err=>{console.error(err);process.exitCode=1});
