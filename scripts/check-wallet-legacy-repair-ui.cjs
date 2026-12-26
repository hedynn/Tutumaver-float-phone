// Mount the real scoped repair UI and ContentDialog. Mock only the backend,
// whose real IndexedDB settlement is verified by check-wallet-legacy-repair.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {transformSync}=require("esbuild");
const {JSDOM}=require("jsdom");
const {window}=new JSDOM("<div id='root'></div>",{url:"https://fixture.invalid/"});
Object.assign(globalThis,{window,document:window.document,IS_REACT_ACT_ENVIRONMENT:true});
const React=require("react");
const {act}=React;
const {createRoot}=require("react-dom/client");
function load(path, provide={}){
 const mod={exports:{}};
 const code=transformSync(fs.readFileSync(path,"utf8"),{loader:"tsx",jsx:"automatic",format:"cjs"}).code;
 new Function("module","exports","require",code)(mod,mod.exports,id=>Object.hasOwn(provide,id)?provide[id]:require(id));
 return mod.exports;
}
const modal=load("components/ui/modal.tsx");
const rows=["older","later","last"].map((id,index)=>({id,title:"发红包",amount:-(index+1)*10,currency:"CNY",cardId:"a",createdAt:"2026-01-01T00:00:00Z"}));
let calls=[], repairs=[], inspected=0, fail=true;
const backend={
 isLegacyOrphanDebitCandidate:tx=>tx.title==="发红包",
 inspectLegacyOrphanChatDebits:async owner=>{assert.equal(owner,"role");inspected++;return rows;},
 repairLegacyOrphanChatDebits:async(owner,snapshots)=>{const ids=snapshots.map(tx=>tx.id); assert.deepEqual(snapshots,rows.filter(tx=>ids.includes(tx.id)));calls.push([owner,ids]);if(fail)throw Error("凭据变化，未修改钱包");return {cards:[{id:"a",title:"账户"}],transactions:rows.filter(r=>!ids.includes(r.id))};}
};
const {WalletLegacyRepair}=load("components/chat/wallet-legacy-repair.tsx",{
 "@/components/ui/modal":modal,
 "@/lib/chat-wallet-legacy-repair":backend,
 "@/lib/wallet-storage":{formatCurrencyAmount:(amount,currency)=>currency+" "+amount.toFixed(2),roundWalletMoney:n=>Math.round(n*100)/100},
 "./wallet-ledger.module.css":Object.fromEntries(["legacyRepairAction","legacyRepairBody","legacyRepairList","legacyRepairRow","legacyRepairCheck","legacyRepairInfo","legacyRepairSummary","entryError"].map(key=>[key,key])),
});
const root=createRoot(document.getElementById("root"));
const button=text=>[...document.querySelectorAll("button")].find(b=>b.textContent===text);
const rowButtons=()=>[...document.querySelectorAll('button[aria-pressed]')];
async function click(el){assert.ok(el);await act(async()=>{el.click();await Promise.resolve();});}
(async()=>{
 await act(async()=>root.render(React.createElement(WalletLegacyRepair,{ownerId:"role",wallet:{cards:[{id:"a",title:"账户"}],transactions:rows},onRepaired:s=>repairs.push(s)})));
 await click(button("核对旧版扣款"));
 assert.equal(inspected,1);
 assert.equal(button("继续").disabled,true);
 assert(rowButtons().every(b=>b.getAttribute("aria-pressed")==="false"));
 await click(rowButtons()[0]); await click(rowButtons()[2]);
 assert.match(document.body.textContent,/已选 2 笔/);
 await click(button("继续"));
 assert.equal(calls.length,0);
 assert.match(document.body.textContent,/CNY 40.00/);
 await click(button("返回"));
 assert.equal(calls.length,0);
 await click(rowButtons()[0]); await click(rowButtons()[1]);
 await click(button("继续"));
 await click(button("确认修复"));
 assert.deepEqual(calls,[["role",["later","last"]]]);
 assert.equal(repairs.length,0);
 assert.match(document.body.textContent,/凭据变化/);
 fail=false;
 await click(button("继续")); await click(button("确认修复"));
 assert.deepEqual(calls,[["role",["later","last"]],["role",["later","last"]]]);
 assert.equal(repairs.length,1);
 assert.match(document.body.textContent,/已修复 2 笔/);
 assert.match(document.body.textContent,/CNY 50.00/);
 await click(button("完成"));
 assert.equal(document.querySelector(".modal-dialog"),null);
 await act(async()=>root.unmount());
 console.log("PASS legacy repair selection starts empty, explicit two-step confirmation, exact owner/IDs, no false success on failure, success receipt");
})().catch(error=>{console.error(error);process.exitCode=1;});
