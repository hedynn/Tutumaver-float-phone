const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),ts=require('typescript');
const data=new Map();global.window={dispatchEvent(){}};global.CustomEvent=class{};
const kv={kvGet:k=>data.get(k)||null,kvSet:(k,v)=>data.set(k,v),registerKvMigration(){}};
const cache=new Map();function load(name){if(cache.has(name))return cache.get(name);let m={exports:{}};const code=ts.transpileModule(fs.readFileSync(path.join('lib',name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','module','exports',code)(id=>id==='./kv-db'?kv:id==='./media-preferences'?{mediaScope:()=>({source:'album_then_generated'})}:load(id.replace('./','')),m,m.exports);cache.set(name,m.exports);return m.exports;}
const store=load('photo-library-storage'),ownership=load('photo-ownership'),usage=load('photo-library-usage');
const user=store.appendUserGeneratedPhoto({assetId:'asset1',prompt:'用户在东京拍的花',appId:'chat'});
assert.equal(store.generatedPhotoOwner(user),ownership.USER_PHOTO_OWNER);assert.deepEqual(user.linkedCharacterIds,[]);assert.deepEqual(user.sharedPairIds,[]);
assert(!ownership.photoAccessibleToCharacter(user,'a'));assert(!usage.canAutoUsePhoto(user,'a','dm_user'));
const pair=store.createPhotoSharedPairId(ownership.USER_PHOTO_OWNER,'a');store.updatePhotoRecord(user.id,{sharedPairIds:[pair]});let photo=store.loadPhotoLibrary().photos[0];
assert.equal(store.generatedPhotoOwner(photo),ownership.USER_PHOTO_OWNER);assert(ownership.photoAccessibleToCharacter(photo,'a'));assert(usage.canAutoUsePhoto(photo,'a','dm_user'));assert(!ownership.photoAccessibleToCharacter(photo,'b'));assert(!usage.canAutoUsePhoto(photo,'b','moments'));
store.createPhotoAlbum(ownership.USER_PHOTO_OWNER,'User 生图',[photo.id],'generated');assert.equal(store.loadPhotoLibrary().albums[0].photoIds[0],photo.id);
store.updatePhotoRecord(photo.id,{sharedPairIds:[]});photo=store.loadPhotoLibrary().photos[0];assert(!usage.canAutoUsePhoto(photo,'a','dm_user'),'revoking sharing removes role access');assert.equal(photo.assetId,'asset1');
const legacy={...photo,id:'legacy',generatedByUser:undefined,generatedByCharacterId:'a',linkedCharacterIds:['a']};store.appendPhotoRecords([legacy]);assert.equal(store.generatedPhotoOwner(store.loadPhotoLibrary().photos.find(p=>p.id==='legacy')),'a','ambiguous old photos are not silently reattributed');
store.updatePhotoRecord('legacy',{generatedByUser:true,generatedByCharacterId:undefined,linkedCharacterIds:[]});assert.equal(store.generatedPhotoOwner(store.loadPhotoLibrary().photos.find(p=>p.id==='legacy')),ownership.USER_PHOTO_OWNER);
assert(!usage.canAutoUsePhoto({...photo,linkedCharacterIds:['a']},'a','moments'),'legacy linked recipient does not bypass explicit user sharing');
console.log('PASS User photo album: independent ownership, persisted album, explicit sharing/revoke, role isolation, manual legacy correction, recipient links cannot bypass access. No API calls.');
// One lookup per selection, including album and stack notes. Keep access checks live.
async function checkPhotoSelection() {
  cache.set("chat-asset-storage", { getChatImageFromIndexedDB: async id => "data:" + id });
  for (const name of ["chat-engine", "character-storage", "settings-storage"]) cache.set(name, {});
  cache.set("photo-library-vision", { appearanceToText: () => "", photoTraitsTextForCharacter: () => "" });
  const { resolvePhotoForUse } = load("photo-library-resolver");
  const rows = Array.from({length: 30}, (_, i) => ({
    id: "sample" + i, assetId: "asset" + i, visionStatus: "done", linkedCharacterIds: ["owner"],
    subject: i === 2 ? "樱花" : "草原", stackId: i === 2 ? "sample1" : undefined,
    stackStoryNote: i === 1 ? "旅行日记" : undefined,
  }));
  store.appendPhotoRecords(rows);
  store.createPhotoAlbum("owner", "旅行相册", ["sample2"]);
  const read = kv.kvGet;
  let reads = 0;
  kv.kvGet = key => { if (key === store.PHOTO_LIBRARY_STORAGE_KEY) reads++; return read(key); };
  const request = { channel: "dm_user", characterId: "owner", description: "樱花" };
  try {
    const match = await resolvePhotoForUse(request);
    assert.equal(match.photo.id, "sample2");
    assert.equal(reads, 1);
    assert.equal(await resolvePhotoForUse({...request, characterId: "other"}), null);
    store.updatePhotoRecord("sample2", { seriesId: "trip" });
    assert.equal(store.loadPhotoLibrary().photos.find(p => p.id === "sample1").seriesId, "trip");
    store.removePhotoRecord("sample1");
    const remaining = store.loadPhotoLibrary().photos.find(p => p.id === "sample2");
    assert.equal(remaining.stackId, undefined);
    assert.match(remaining.storyNote, /旅行日记/);
    console.log("PASS single-read photo selection, access isolation and stack edits");
  } finally {
    kv.kvGet = read;
  }
}
// Exercise the production generation component with a recipient present.
(async()=>{
 await checkPhotoSelection();
 const {JSDOM}=require(process.env.JSDOM_PATH||'jsdom');const dom=new JSDOM('<div id="root"></div>',{url:'https://photo-test.invalid'});
 global.window=dom.window;global.document=dom.window.document;global.CustomEvent=dom.window.CustomEvent;global.Event=dom.window.Event;global.MutationObserver=dom.window.MutationObserver;Object.defineProperty(global,'navigator',{value:dom.window.navigator,configurable:true});global.IS_REACT_ACT_ENVIRONMENT=true;
 const React=require('react'),{createRoot}=require('react-dom/client');let applied;
 const text=load('text-image-storage');const stubs={'react':React,'react/jsx-runtime':require('react/jsx-runtime'),'react-dom':require('react-dom'),'lucide-react':require('lucide-react'),'@/lib/media-cache-storage':{isMediaStoreRef:()=>false},'@/lib/chat-asset-storage':{getChatImageFromIndexedDB:async()=>'',saveChatImageToIndexedDB:async()=> 'dom-generated'},'@/lib/image-generation-service':{generateImageFromConfiguredApi:async()=>({blob:new Blob(['test']),prompt:'用户新提示词'})},'@/lib/photo-device-save':{},'@/lib/photo-library-storage':store,'@/lib/text-image-storage':text,'@/lib/text-image-mask':{loadTextImageMask:()=>'',textImageMaskEnabled:()=>false,TEXT_IMAGE_MASK_UPDATED:'mask-event'}};
 const controls={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync('components/media/image-subject-controls.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText)(require,controls,controls.exports);stubs['./image-subject-controls']=controls.exports;
 const m={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync('components/media/text-image.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText)(id=>{assert(id in stubs,id);return stubs[id]},m,m.exports);
 const root=createRoot(document.getElementById('root'));try{
 React.act(()=>root.render(React.createElement(m.exports.TextImage,{appId:'chat',contentId:'user-message',prompt:'用户提示词',characterId:'recipient-a',userOwned:true,onApply:ref=>applied=ref})));
 React.act(()=>document.querySelector('[aria-label="查看图片提示词"]').click());
 await React.act(async()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='生成图片').click());
 const saved=store.loadPhotoLibrary().photos.find(p=>p.assetId==='dom-generated');assert(saved?.generatedByUser);assert.equal(saved.generatedByCharacterId,undefined);assert.deepEqual(saved.linkedCharacterIds,[]);assert.equal(applied,'asset://dom-generated');
 console.log('PASS User image generation DOM: recipient present, image adopted to content, exclusively saved to User album without recipient permission.');
 }finally{React.act(()=>root.unmount());dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
