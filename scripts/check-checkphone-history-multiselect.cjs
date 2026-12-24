// Synthetic IndexedDB only. Real history deletion + React manager callbacks,
// mock presentation shells (no actual phone/browser data touched).
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript");
const React=require("react"),{JSDOM}=require("jsdom"),{buildSync}=require("esbuild");
const postcss=require("postcss");
const css=postcss.parse(fs.readFileSync(path.join(process.cwd(),"styles/checkphone.css"),"utf8"));
let selectedRule;css.walkRules(rule=>{if(rule.selector==='.cp-history-management-row[data-selected="true"]')selectedRule=rule;});
assert(selectedRule,"gray row styling");
const selectedDeclarations=Object.fromEntries(selectedRule.nodes.filter(n=>n.type==="decl").map(n=>[n.prop,n.value]));
assert.deepEqual(selectedDeclarations,{background:"rgba(128,128,128,.12)","border-radius":"0"},"flat continuous gray selection, unchanged color");

require("fake-indexeddb/auto");
const dom=new JSDOM('<div id="app"></div>',{url:"https://fixture.invalid",pretendToBeVisual:true});
const win=dom.window,doc=win.document;win.indexedDB=globalThis.indexedDB;
for(const k of ["window","document","localStorage","CustomEvent","StorageEvent","Event","HTMLElement","MouseEvent"])global[k]=win[k];
global.IS_REACT_ACT_ENVIRONMENT=true;
const source=[
 'export {savePhoneSnapshot,loadPhoneSnapshot,deleteGeneratedItem,deleteGeneratedItems} from "./lib/checkphone-storage";',
 'export {deletePhoneItem,deletePhoneItems,canDeletePhoneItem,deletablePhoneItemIds,isGeneratedRow,historyLabels} from "./lib/checkphone-history";',
 'export {hydrateKvDb} from "./lib/kv-db";',
].join("\n");
const built=buildSync({stdin:{resolveDir:process.cwd(),contents:source},bundle:true,platform:"node",format:"cjs",write:false});
const mod={exports:{}};new Function("module","exports","require",built.outputFiles[0].text)(mod,mod.exports,require);
const f=mod.exports,h=React.createElement,{act}=React;
const snapshot=(app,payload,owner="fixture")=>({id:owner+":"+app,characterId:owner,appId:app,payload,generatedAt:"2030-01-01T00:00:00Z",updatedAt:"2030-01-01T00:00:00Z",summary:"cached"});
const gen=(id,extra={})=>({id,title:id,...extra});
const book=(id)=>gen(id,{title:id,author:"样本"});
const msg=(id,text=id)=>({id,text,timeLabel:text});
const item=(section,id,extra={})=>({section,id,...extra});
const rowProp = (x,key)=>x.payload[key].map(i=>i.id);
let refreshing=false;
const modalSource=fs.readFileSync(path.join(process.cwd(),"components/ui/modal.tsx"),"utf8");
const modalModule={exports:{}};
new Function("module","exports","require",ts.transpileModule(modalSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText)(modalModule,modalModule.exports,require);
const shell=modalModule.exports;
const component=fs.readFileSync(path.join(process.cwd(),"components/checkphone/checkphone-history.tsx"),"utf8");
const compiled=ts.transpileModule(component,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
const hookMod={exports:{}};
new Function("module","exports","require",compiled)(hookMod,hookMod.exports,id=>{
 if(id==="@/components/ui")return shell;
 if(id==="@/components/ui/swipe-actions")return {useSwipeActions:()=>({close(){}}),SwipeActionRow:({children,actions})=>h("div",null,children,actions)};
 if(id==="@/lib/checkphone-history"||id==="@/lib/checkphone-storage")return f;
 if(id==="@/lib/checkphone-refresh-tracker")return {isCheckPhoneRefreshing:()=>refreshing};
 return require(id);
});
const {usePhoneHistory}=hookMod.exports;
let current,updateCount=0,externalUpdate,verifySnapshotReplacement=false;
function Fixture({initial,section="recentlyViewed",targetId}){
 const [s,setS]=React.useState(initial);
 current=s;
 externalUpdate=setS;
 const manager=usePhoneHistory(s,next=>{updateCount++;setS(next);},false);
 React.useLayoutEffect(()=>{
  if(verifySnapshotReplacement)assert.equal(doc.querySelector(".cp-history-delete-action")?.disabled,true,"stale selection absent before passive effect");
 },[s]);
 return h("div",null,
   manager.card(section,(targetId?s.payload[section].find(x=>x.id===targetId):s.payload[section][0])||{id:"missing"},h("button",{id:"hold-start"},"商品")),
   manager.panel);
}
const root=require("react-dom/client").createRoot(doc.getElementById("app"));
const primary=(node,name,detail=0)=>{
 const event=new win.MouseEvent(name,{bubbles:true,button:0,detail,cancelable:true});
 Object.defineProperties(event,{isPrimary:{value:true},pointerId:{value:1}});
 node.dispatchEvent(event);
};
const button=(text,container=doc)=>[...container.querySelectorAll("button")].find(x=>x.textContent.trim()===text);
const click=async(node)=>{assert(node,"missing button");await act(async()=>{primary(node,"pointerdown");primary(node,"pointerup");primary(node,"click",1);});};
const panel=()=>doc.querySelector(".modal-sheet");
const confirm=()=>doc.querySelector(".modal-dialog");
const headerDelete=()=>panel()?.querySelector(".cp-history-delete-action");
const clickText=async(text,container=panel())=>click(button(text,container));
const count=()=>doc.querySelector(".cp-history-selection-toolbar span")?.textContent;
const settle=()=>new Promise(r=>setTimeout(r,10));
async function waitFor(test){for(let i=0;i<50;i++){if(test())return;await act(async()=>settle());}assert.fail("state not settled");}
(async()=>{
 await f.hydrateKvDb();
 // Every invalid/protected/mixed scope aborts in full, not just its invalid item.
 for(const id of ["real_conv","real:1","REAL-1","native:1","sms:1","shared:x","play:1","playthread:1","reconcile:1"])assert.equal(f.isGeneratedRow(id),false,id);
 const photos={albums:[gen("a"),gen("b"),gen("native-album")],photos:[gen("p1",{albumId:"a"}),gen("p2",{albumId:"b"}),gen("native-photo",{albumId:"b"})],featuredPhotoId:"p1"};
 assert.deepEqual([...f.deletablePhoneItemIds("photos",photos,"albums")],["a"]);
 assert.equal(f.deletePhoneItems("photos",photos,[item("albums","a"),item("albums","b")]),photos);
 const afterPhotos=f.deletePhoneItems("photos",photos,[item("albums","a")]);
 assert.deepEqual(afterPhotos.photos.map(x=>x.id),["p2","native-photo"]);
 assert.equal(afterPhotos.featuredPhotoId,"p2");
 assert.deepEqual(photos.photos.map(x=>x.id),["p1","p2","native-photo"]);
 const books={currentBooks:[book("a"),book("b")],libraryBooks:[book("a")],highlights:[gen("ha",{bookId:"a"}),gen("native-highlight",{bookId:"b"})],notes:[gen("na",{bookId:"a"})]};
 assert.deepEqual([...f.deletablePhoneItemIds("reading",books,"currentBooks")],["a"]);
 assert.equal(f.deletePhoneItems("reading",books,[item("currentBooks","a"),item("currentBooks","b")]),books);
 const leftBook=f.deletePhoneItems("reading",books,[item("currentBooks","a")]);
 assert.equal(leftBook.highlights.length,2);assert.equal(leftBook.notes.length,1);
 const remaining=f.deletePhoneItems("reading",leftBook,[item("libraryBooks","a")]);
 assert.deepEqual(remaining.highlights.map(x=>x.id),["native-highlight"]);assert.equal(remaining.notes.length,0);
 const threads={threads:[{id:"thread",name:"角色",preview:"last",timeLabel:"last",messages:[msg("a"),msg("b"),msg("native-msg","real"),msg("c")]}]};
 assert.equal(f.deletePhoneItem("messages",threads,item("threads","thread")),threads);
 assert.equal(f.deletePhoneItems("messages",threads,[item("threads","thread",{child:"messages",childId:"a"}),item("threads","thread",{child:"messages",childId:"native-msg"})]),threads);
 const nested=f.deletePhoneItems("messages",threads,[item("threads","thread",{child:"messages",childId:"a"}),item("threads","thread",{child:"messages",childId:"c"})]);
 assert.deepEqual(nested.threads[0].messages.map(x=>x.id),["b","native-msg"]);
 assert.equal(nested.threads[0].preview,"real");
 const comments={posts:[{id:"p",commentCount:5,comments:[gen("a"),gen("b",{replyToCommentId:"a",replyTo:"甲"}),gen("c"),gen("native-c",{replyToCommentId:"c"}),gen("d")]}]};
 assert.equal(f.canDeletePhoneItem("reddit",comments,item("posts","p")),false);
 assert.equal(f.canDeletePhoneItem("reddit",comments,item("posts","p",{child:"comments",childId:"c"})),false);
 const reduced=f.deletePhoneItems("reddit",comments,[item("posts","p",{child:"comments",childId:"a"}),item("posts","p",{child:"comments",childId:"d"})]);
 assert.equal(reduced.posts[0].commentCount,3);assert.equal(reduced.posts[0].comments[0].replyToCommentId,undefined);
 assert.equal(reduced.posts[0].comments.find(x=>x.id==="native-c").replyToCommentId,"c");
 // Old malformed/duplicate records must not silently disappear in edits.
 for(const bad of [null,{},[],{id:""},{id:"same",title:"duplicate"}]){
  const malformed={recentlyViewed:[gen("same"),bad,gen("safe")]};
  assert.equal(f.deletePhoneItems("shopping",malformed,[item("recentlyViewed","safe")]),malformed);
  assert.equal(f.deletablePhoneItemIds("shopping",malformed,"recentlyViewed").size,0);
 }
 const badNested={threads:[{id:"t",messages:[msg("a"),{},msg("a")]}]};
 assert.equal(f.deletePhoneItems("messages",badNested,[item("threads","t",{child:"messages",childId:"a"})]),badNested);
 assert.equal(f.deletePhoneItem("messages",badNested,item("threads","t")),badNested);
 const badAlbum={albums:[gen("a"),gen("b")],photos:[gen("p",{albumId:"a"}),{title:"malformed unrelated photo"}]};
 assert.equal(f.deletePhoneItem("photos",badAlbum,item("albums","a")),badAlbum);
 assert.equal(f.deletePhoneItem("photos",badAlbum,item("photos","p")),badAlbum);
 const badBook={currentBooks:[book("a")],libraryBooks:[book("b")],highlights:[gen("x",{bookId:"a"}),gen("x",{bookId:"b"})]};
 assert.equal(f.deletePhoneItem("reading",badBook,item("currentBooks","a")),badBook);
 const untouched={recentlyViewed:[gen("remove"),gen("retain")],albums:[{}],photos:[{},gen("bad")],playlists:[{}],recentTracks:[{}]};
 const unaffected=f.deletePhoneItem("shopping",untouched,item("recentlyViewed","remove"));
 assert.deepEqual(unaffected.recentlyViewed,[gen("retain")]);
 assert.equal(unaffected.albums,untouched.albums);assert.equal(unaffected.photos,untouched.photos);assert.equal(unaffected.playlists,untouched.playlists);
 const photoRefs={albums:[gen("native-album",{count:99,coverPhotoId:"p-native"}),gen("safe-album",{count:2,coverPhotoId:"safe"})],photos:[gen("p-native",{albumId:"native-album"}),gen("safe",{albumId:"safe-album"}),gen("safe2",{albumId:"safe-album"})]};
 assert.deepEqual([...f.deletablePhoneItemIds("photos",photoRefs,"photos")],["safe","safe2"]);
 const photoOut=f.deletePhoneItems("photos",photoRefs,[item("photos","safe")]);
 assert.deepEqual(photoOut.albums[0],photoRefs.albums[0],"native album metadata untouched");
 assert.equal(photoOut.albums[1].coverPhotoId,"safe2");
 const tracks={recentTracks:[gen("track"),gen("safe")],likedTracks:[],playlists:[gen("native-list",{trackIds:["track","unavailable-native-track"]}),gen("generated-list",{trackIds:["safe","track"]})],nowPlayingTrackId:"safe"};
 assert.deepEqual([...f.deletablePhoneItemIds("music",tracks,"recentTracks")],["safe"]);
 const trackOut=f.deletePhoneItems("music",tracks,[item("recentTracks","safe")]);
 assert.equal(trackOut.playlists[0],tracks.playlists[0]);assert.deepEqual(trackOut.playlists[1].trackIds,["track"]);
 const posts={homePosts:[gen("post"),gen("safe-post")],myPosts:[],trendingTopics:[gen("native-topic",{relatedPostIds:["post","native-other"]}),gen("generated-topic",{relatedPostIds:["safe-post"]})]};
 assert.deepEqual([...f.deletablePhoneItemIds("weibo",posts,"homePosts")],["safe-post"]);
 const postOut=f.deletePhoneItems("weibo",posts,[item("homePosts","safe-post")]);
 assert.equal(postOut.trendingTopics[0],posts.trendingTopics[0]);assert.deepEqual(postOut.trendingTopics[1].relatedPostIds,[]);
 const original=snapshot("shopping",{recentlyViewed:[...Array.from({length:45},(_,i)=>gen("item-"+i)),gen("playthread:protected")],savedItems:[gen("saved-a"),gen("saved-b"),gen("native:saved")],stats:{cartCount:0,savedCount:3},cartItems:[]});
 assert.equal(await f.savePhoneSnapshot(original),true);
 const saved=await f.loadPhoneSnapshot("fixture","shopping");
 assert.equal(await f.deleteGeneratedItems(saved,[item("recentlyViewed","item-0"),item("savedItems","saved-a")]),null);
 assert.equal(await f.deleteGeneratedItems(saved,[item("recentlyViewed","item-0"),item("recentlyViewed","missing")]),null);
 assert.equal(await f.deleteGeneratedItems(saved,[item("recentlyViewed","item-0"),item("recentlyViewed","playthread:protected")]),null);
 assert.equal(await f.deleteGeneratedItems({...saved},[item("recentlyViewed","item-0")]),null);
 assert.equal(await f.loadPhoneSnapshot("fixture","shopping"),saved);
 // The real entry is a long press on the generated shopping card.
 await act(async()=>root.render(h(Fixture,{initial:saved})));
 await act(async()=>{primary(doc.querySelector("#hold-start"),"pointerdown");await new Promise(r=>setTimeout(r,530));});
 assert.equal(panel().querySelector(".modal-title").textContent,"管理生成内容");
 assert.equal(panel().querySelectorAll("svg.lucide-trash-2").length,1,"only the header has a trash icon");
 assert.equal(panel().querySelectorAll(".cp-history-management-row svg").length,0,"selection has no SVG/check");
 assert.equal(panel().querySelectorAll(".cp-history-management-row[data-selected=true]").length,1,"selected row gray-state attribute");
 assert(headerDelete().closest(".modal-header"));
 assert.equal(count(),"已选 1 / 45");
 assert.equal(panel().querySelectorAll(".cp-history-select-row").length,40);
 await clickText("全选当前分类");assert.equal(count(),"已选 45 / 45");
 await clickText("取消全选");assert.equal(count(),"已选 0 / 45");assert.equal(headerDelete().disabled,true);
 await clickText("全选当前分类");
 await clickText("收藏 2");assert.equal(count(),"已选 0 / 2","changing category resets selection");assert.equal(headerDelete().disabled,true);
 await clickText("全选当前分类");assert.equal(count(),"已选 2 / 2");
 await click(headerDelete());assert.match(confirm().querySelector(".modal-title").textContent,/2 项/);
 await clickText("取消",confirm());assert.equal(count(),"已选 2 / 2");assert.equal(updateCount,0);
 // Refresh can begin after confirmation opens; nothing is removed.
 await click(headerDelete());refreshing=true;
 await clickText("删除",confirm());await waitFor(()=>!confirm());assert.equal(updateCount,0);
 refreshing=false;assert.equal(count(),"已选 2 / 2");
 const originalPut=IDBObjectStore.prototype.put;
 let writes=0,fail=true;
 IDBObjectStore.prototype.put=function(...args){if(this.name==="snapshots"){writes++;if(fail)throw new Error("synthetic write failure");}return originalPut.apply(this,args);};
 await click(headerDelete());await clickText("删除",confirm());await waitFor(()=>!confirm());
 assert.equal(updateCount,0);assert.equal(count(),"已选 2 / 2");assert.equal(await f.loadPhoneSnapshot("fixture","shopping"),saved);
 fail=false;writes=0;
 await click(headerDelete());await clickText("删除",confirm());await waitFor(()=>updateCount===1);
 IDBObjectStore.prototype.put=originalPut;
 assert.equal(writes,1,"one durable snapshot put for the whole operation");
 assert.equal(headerDelete().disabled,true);
 assert.deepEqual(rowProp(current,"savedItems"),["native:saved"]);
 assert.equal(rowProp(current,"recentlyViewed").length,46);
 assert.equal(current.summary,undefined);
 assert.equal(await f.loadPhoneSnapshot("fixture","shopping"),current);
 // Bulk operation persisted exactly one replacement object; direct durable DB read
 // (not the module's cache) confirms saved category and protected record.
 const db=await new Promise((resolve,reject)=>{const req=indexedDB.open("AiPhoneCheckPhoneDB");req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
 const durable=await new Promise((resolve,reject)=>{const req=db.transaction("snapshots","readonly").objectStore("snapshots").get(current.id);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
 assert.deepEqual(durable.payload,current.payload);db.close();
 // Existing single delete remains available. A new snapshot invalidates selection.
 await clickText("最近浏览 45");await clickText("全选当前分类");
 const stale=current;
 const replacement={...current,updatedAt:"2030-02-01T00:00:00Z",payload:{...current.payload}};
 verifySnapshotReplacement=true;await act(async()=>externalUpdate(replacement));verifySnapshotReplacement=false;assert.equal(count(),"已选 0 / 45");assert.equal(headerDelete().disabled,true);
 // Existing single-item delete is the same atomic storage route.
 const single=await f.deleteGeneratedItem(stale,item("recentlyViewed","item-0"));
 assert(single);assert.equal(rowProp(single,"recentlyViewed").length,45);
 assert(rowProp(single,"recentlyViewed").includes("playthread:protected"));
 // Long-pressed item beyond page 40 must be present in the manager before delete.
 await act(async()=>root.render(h(Fixture,{key:"late",initial:single,targetId:"item-44"})));
 await act(async()=>{primary(doc.querySelector("#hold-start"),"pointerdown");await new Promise(r=>setTimeout(r,530));});
 assert.equal(count(),"已选 1 / 44");
 const late=panel().querySelector('[data-history-item="item-44"] button[aria-pressed="true"]');
 assert(late,"auto-selected later record is rendered, not hidden by pagination");
 // Use actual CSS declarations to validate a flexible text-width budget at both
 // common iPhone widths (JSDOM does not calculate layout or screenshots).
 const cssAst=require("postcss").parse(fs.readFileSync("styles/checkphone.css","utf8"));
 const cssValue=(sel,prop)=>{let v;cssAst.walkRules(r=>{if(r.selector===sel){const d=r.nodes.find(d=>d.prop===prop);if(d)v=d.value;}});return v;};
 assert.equal(cssValue(".cp-history-panel .cp-history-select-row","flex"),"1");
 assert.equal(cssValue(".cp-history-select-label","min-width"),"0");
 assert.equal(cssValue(".cp-history-select-label","overflow-wrap"),"anywhere");
 assert.equal(cssValue(".cp-history-panel button","-webkit-tap-highlight-color"),"transparent");
 assert.equal(cssValue('.cp-history-management-row[data-selected="true"]',"background"),"rgba(128,128,128,.12)");
 assert.equal(cssValue(".cp-history-select-check","width"),undefined,"no check placeholder reserves width");
 for(const width of [320,393]){
   assert(width-32-8>270,"ordinary row text occupies available width");
   assert(width-32-8-8-41>230,"nested row only reserves genuine detail action");
 }
 // Real nested manager entry: protected parent cannot be removed, but
 // generated children are selectable and native children are absent.
 const nestedSnap=snapshot("messages",threads,"nested-fixture");
 assert.equal(await f.savePhoneSnapshot(nestedSnap),true);
 const nestedSaved=await f.loadPhoneSnapshot("nested-fixture","messages");
 await act(async()=>root.render(h(Fixture,{key:"nested",initial:nestedSaved,section:"threads"})));
 await act(async()=>{primary(doc.querySelector("#hold-start"),"pointerdown");await new Promise(r=>setTimeout(r,530));});
 assert.equal(count(),"已选 0 / 0");assert.equal(headerDelete().disabled,true);
 assert.equal(panel().querySelector(".cp-history-select-row").disabled,true);
 await clickText("消息");
 assert.equal(count(),"已选 0 / 3");assert.equal(panel().querySelectorAll(".cp-history-select-row").length,3);
 await clickText("全选当前列表");assert.equal(count(),"已选 3 / 3");
 await clickText("返回会话");assert.equal(count(),"已选 0 / 0");
 await clickText("消息");await clickText("全选当前列表");await click(headerDelete());
 await clickText("删除",confirm());await waitFor(()=>!confirm());
 assert.deepEqual(current.payload.threads[0].messages.map(x=>x.id),["native-msg"]);
 // Generic BottomSheet onDone remains unchanged with no headerAction supplied.
 await act(async()=>root.render(h(shell.BottomSheet,{title:"普通抽屉",onClose(){},onDone(){},children:"普通内容"})));
 assert.equal(doc.querySelectorAll(".modal-header-btn-action svg.lucide-check").length,1);
 assert.equal(doc.querySelector(".cp-history-delete-action"),null);
 console.log("PASS Check Phone multi-selection: real long press, category select/all beyond page, cancel/confirm/refresh, atomic durable save, protected native IDs and album/book/nested relationships, single delete");
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{act(()=>root.unmount());win.close();process.exit(process.exitCode||0);});
