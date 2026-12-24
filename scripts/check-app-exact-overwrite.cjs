// Synthetic ZIPs only. Exercise the same export/import, IndexedDB and cache
// paths as Settings → Data management → CheckPhone.
const assert = require("node:assert/strict");
const { buildSync } = require("esbuild");
const { JSDOM } = require("jsdom");
const JSZip = require("jszip");
require("fake-indexeddb/auto");
const dom = new JSDOM("", { url: "https://fixture.invalid" });
dom.window.indexedDB = globalThis.indexedDB;
dom.window.IDBKeyRange = globalThis.IDBKeyRange;
for (const key of ["window", "document", "localStorage", "CustomEvent", "StorageEvent", "Event", "FileReader"]) {
    Object.defineProperty(globalThis, key, { configurable: true, value: key === "window" ? dom.window : dom.window[key] });
}
// Node's native Blob (used by the bundled ZIP writer) and JSDOM's Blob
// have different brands. Keep real JSDOM FileReader for its own Blob;
// bridge only a native Node Blob's byte/data-URL read in the fixture.
const DomReader=dom.window.FileReader;
class FixtureReader {
    constructor(){this.reader=new DomReader();}
    readAsArrayBuffer(blob){this.read(blob,false);}
    readAsDataURL(blob){this.read(blob,true);}
    read(blob,dataUrl){
        if(typeof blob.arrayBuffer==="function"){
            blob.arrayBuffer().then(buffer=>{
                this.result=dataUrl?"data:"+blob.type+";base64,"+Buffer.from(buffer).toString("base64"):buffer;
                this.onload?.({target:this});
            },error=>{this.error=error;this.onerror?.({target:this});});
            return;
        }
        this.reader.onload=()=>{this.result=this.reader.result;this.onload?.({target:this});};
        this.reader.onerror=()=>{this.error=this.reader.error;this.onerror?.({target:this});};
        if(dataUrl)this.reader.readAsDataURL(blob);else this.reader.readAsArrayBuffer(blob);
    }
}
Object.defineProperty(globalThis,"FileReader",{configurable:true,value:FixtureReader});
const source = [
    'export {createBackupBlob,importBackupBlob} from "./lib/data-management/backup";',
    'export {importSource} from "./lib/data-management/idb";',
    'export {hydrateKvDb,kvGet,kvSetAsync} from "./lib/kv-db";',
    'export {savePhoneSnapshot,savePhoneManifest,clearPhoneSnapshot,loadPhoneSnapshot,deleteGeneratedItem} from "./lib/checkphone-storage";',
].join("\n");
const built = buildSync({ stdin: { resolveDir: process.cwd(), contents: source }, bundle: true, platform: "node", format: "cjs", write: false });
const moduleFixture = { exports: {} };
new Function("module", "exports", "require", built.outputFiles[0].text)(moduleFixture, moduleFixture.exports, require);
const f = moduleFixture.exports;

const request = r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
const done = t=>new Promise((res,rej)=>{t.oncomplete=res;t.onabort=()=>rej(t.error);t.onerror=()=>rej(t.error)});
const zipMutate=async(blob,edit)=>{
  const zip=await JSZip.loadAsync(Buffer.from(await blob.arrayBuffer()));
  const manifest=JSON.parse(await zip.file("manifest.json").async("string"));
  await edit(zip,manifest);
  zip.file("manifest.json",JSON.stringify(manifest));
  return zip.generateAsync({type:"nodebuffer"});
};
(async()=>{
  await f.hydrateKvDb();
  const shop="ai_phone_shopping_state_v1", wallet="ai_phone_wallet_state_v1";
  await f.kvSetAsync(shop,'{"old":1}'); await f.kvSetAsync(wallet,'{"sibling":1}');
  const shopping=await f.createBackupBlob(["apps"],{appId:"shopping"});
  assert.equal(shopping.manifest.appId,"shopping");
  await f.kvSetAsync(shop,'{"old":2,"new":3}');await f.kvSetAsync(wallet,'{"sibling":2}');
  const opts={overwrite:true};
  const imp=async(blob,module)=>f.importBackupBlob(Buffer.from(await blob.arrayBuffer()),[module],opts);
  await imp(shopping.blob,"apps");assert.equal(f.kvGet(shop),'{"old":1}');assert.equal(f.kvGet(wallet),'{"sibling":2}');
  // Same old app identification remains accepted without new manifest marker.
  const legacy=await zipMutate(shopping.blob,async(_zip,m)=>{delete m.appId});
  await f.kvSetAsync(shop,'{"old":3}');await f.importBackupBlob(legacy,["apps"],opts);assert.equal(f.kvGet(shop),'{"old":1}');
  // A source with another app's key may not even write it, let alone erase it.
  const forged=await zipMutate(shopping.blob,async(zip,m)=>{
    const name=Object.keys(zip.files).find(x=>/^modules.*json$/.test(x));
    const data=JSON.parse(await zip.file(name).async("string"));data.sources[0].records[0].key=wallet;zip.file(name,JSON.stringify(data));
  });
  await assert.rejects(()=>f.importBackupBlob(forged,["apps"],opts));
  await assert.rejects(()=>f.importBackupBlob(forged,["apps"],{overwrite:false}));assert.equal(f.kvGet(wallet),'{"sibling":2}');
  // Wallet has an owned dynamic prefix; an absent key must be removed.
  const wk="ai_phone_character_wallet_v1_fixture";
  const wNew="ai_phone_character_wallet_v1_later";
  await f.kvSetAsync(wk,'{"balance":1}');
  const walletBackup=await f.createBackupBlob(["apps"],{appId:"wallet"});
  await f.kvSetAsync(wNew,'{"balance":2}');await f.kvSetAsync(shop,'{"sibling":3}');
  await imp(walletBackup.blob,"apps");assert.equal(f.kvGet(wNew),null);assert.equal(f.kvGet(shop),'{"sibling":3}');
  // A legacy module label identical to its single app (voice favorites) is
  // ambiguous and must not silently switch to destructive exact replacement.
  const voiceOpen=indexedDB.open("AiPhoneVoiceFavoritesDB",1);
  voiceOpen.onupgradeneeded=()=>voiceOpen.result.createObjectStore("fixture",{keyPath:"id"});
  const voiceDb=await request(voiceOpen);
  const voicePut=async row=>{const tx=voiceDb.transaction("fixture","readwrite");tx.objectStore("fixture").put(row);await done(tx)};
  const voiceRows=()=>request(voiceDb.transaction("fixture").objectStore("fixture").getAll());
  await voicePut({id:"old",value:1});
  const voiceModule=await f.createBackupBlob(["voice_favorites"]);
  assert.equal(voiceModule.manifest.appId,undefined);
  await voicePut({id:"later",value:2});
  await imp(voiceModule.blob,"voice_favorites");
  assert.equal((await voiceRows()).length,2);
  const voiceApp=await f.createBackupBlob(["voice_favorites"],{appId:"voice"});
  assert.equal(voiceApp.manifest.appId,"voice");
  await voicePut({id:"extra",value:3});
  await imp(voiceApp.blob,"voice_favorites");
  assert.equal((await voiceRows()).length,2);
  voiceDb.close();
  // Story's dedicated DB and KV data, plus empty localStorage source.
  const open=indexedDB.open("AiPhoneStoryDB",1);
  open.onupgradeneeded=()=>{const store=open.result.createObjectStore("sessions",{keyPath:"id"});store.createIndex("uniq","title",{unique:true})};
  const db=await request(open);
  const change=async(rows)=>{const t=db.transaction("sessions","readwrite"),s=t.objectStore("sessions");for (const row of rows)s.put(row);await done(t)};
  const rows=()=>request(db.transaction("sessions").objectStore("sessions").getAll());
  const sk="ai_phone_story_groups_v1";
  await change([{id:"archive",title:"original"}]);await f.kvSetAsync(sk,'["archived"]');
  const story=await f.createBackupBlob(["creative"],{appId:"story"});
  await change([{id:"extra",title:"local"}]);await f.kvSetAsync(sk,'["local"]');localStorage.setItem("story-phone-position","later");
  const missing=await zipMutate(story.blob,async(zip)=>{
    for(const name of Object.keys(zip.files).filter(x=>/^modules.*json$/.test(x))){
      const data=JSON.parse(await zip.file(name).async("string"));
      if(data.sources[0].type==="localStorage") zip.remove(name);
    }
  });
  await assert.rejects(()=>f.importBackupBlob(missing,["creative"],opts));
  assert.equal((await rows()).length,2);assert.equal(localStorage.getItem("story-phone-position"),"later");assert.equal(f.kvGet(sk),'["local"]');
  // Corrupt referenced media (storage string) is rejected before first write.
  const missingMedia=await zipMutate(story.blob,async(zip)=>{
    for(const name of Object.keys(zip.files).filter(x=>/^modules.*json$/.test(x))){
      const data=JSON.parse(await zip.file(name).async("string"));
      if(data.sources[0].type==="kv"){data.sources[0].records[0].value=JSON.stringify({__aiPhoneMediaRef:true,ref:"0".repeat(64),mimeType:"image/png",encoding:"dataurl"});zip.file(name,JSON.stringify(data));}
    }
  });
  await assert.rejects(()=>f.importBackupBlob(missingMedia,["creative"],opts));
  assert.equal((await rows()).length,2);assert.equal(f.kvGet(sk),'["local"]');
  // Force an IDB unique index constraint error after KV/localStorage replacement.
  const duplicate=await zipMutate(story.blob,async(zip,m)=>{
    for(const name of Object.keys(zip.files).filter(x=>/^modules.*json$/.test(x))){
      const data=JSON.parse(await zip.file(name).async("string"));
      if(data.sources[0].type==="indexeddb"){data.sources[0].stores[0].records.push({key:"collision",value:{id:"collision",title:"original"}});zip.file(name,JSON.stringify(data));m.totalRecords++;m.modules[0].records++;}
    }
  });
  await assert.rejects(()=>f.importBackupBlob(duplicate,["creative"],opts),/原数据已保留/);
  assert.equal((await rows()).length,2);assert.equal(localStorage.getItem("story-phone-position"),"later");assert.equal(f.kvGet(sk),'["local"]');
  await imp(story.blob,"creative");
  assert.deepEqual(await rows(),[{id:"archive",title:"original"}]);assert.equal(localStorage.getItem("story-phone-position"),null);assert.equal(f.kvGet(sk),'["archived"]');assert.equal(f.kvGet(shop),'{"sibling":3}');
  // Make localStorage refuse BOTH a new value and restoration. The failure
  // must not falsely claim that every old value was restored.
  localStorage.setItem("story-phone-position","archived-position");
  const failStorage=await f.createBackupBlob(["creative"],{appId:"story"});
  localStorage.setItem("story-phone-position","prior-position");
  const originalSet=dom.window.Storage.prototype.setItem;
  dom.window.Storage.prototype.setItem=function(key,value){
    if(key==="story-phone-position")throw new Error("fixture localStorage quota");
    return originalSet.call(this,key,value);
  };
  try { await assert.rejects(()=>imp(failStorage.blob,"creative"),/回滚未成功/); }
  finally { dom.window.Storage.prototype.setItem=originalSet; }
  db.close();
  console.log("PASS app scope exact overwrite: sibling isolation, legacy label, absent scoped keys/records, missing zero-record source, broken media, constraint rollback.");
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
