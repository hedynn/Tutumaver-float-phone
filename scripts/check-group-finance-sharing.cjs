const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
function load(file,stubs){const code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const module={exports:{}};new Function('require','module','exports',code)(name=>{if(name in stubs)return stubs[name];throw Error('Unexpected dependency '+name)},module,module.exports);return module.exports;}
let canceledId;
const wallet={walletCurrency:c=>c||'CNY',isCanceledChatWalletCard:(_owner,id)=>id===canceledId};
let messages=[],ledger=[],fail=false;
const storage={loadChatMessages:()=>messages,updateMessageMediaData:(id,d)=>{messages=messages.map(m=>m.id===id?{...m,mediaData:d}:m)}};
wallet.recordWalletCredit=input=>{if(fail)return{ok:false,error:'failed'};let transaction=ledger.find(t=>t.relatedMessageId===input.relatedMessageId);if(!transaction){transaction={...input,id:'tx'+ledger.length};ledger.push(transaction)}return{ok:true,transaction}};
let busy=false;
const money=load('lib/group-red-packet.ts',{'./chat-storage':storage,'./wallet-storage':wallet,'./chat-wallet-retry-lock':{isChatWalletRetryBusy:()=>busy}});
busy=true;assert.match(money.claimGroupPacket({sessionId:'s'}, {id:'c',name:'成员'}).error,/钱包正在保存/);busy=false;
for(const currency of ['CNY','USD','KRW','JPY']){
 const units=money.moneyUnits(currency);
 for(let trial=0;trial<200;trial++){
  const total=(4+trial)/units,amounts=[];
  for(let i=0;i<4;i++){const amount=money.calculatePacketShare(total,amounts,4,currency);assert(amount>=1/units);assert(Math.abs(Math.round(amount*units)-amount*units)<1e-8);amounts.push(amount)}
  assert.equal(amounts.reduce((s,a)=>s+Math.round(a*units),0),Math.round(total*units));
 }
 messages=[{id:'p',sessionId:'s',role:'user',mediaType:'red_packet',mediaData:{amount:100,currency,count:4,status:'pending'}}];ledger=[];
 const stale=structuredClone(messages[0]);
 const members=[{id:'user:u',name:'我',userIdentityId:'u'},...Array.from({length:4},(_,i)=>({id:'c'+i,name:'成员'+i,characterId:'c'+i}))];
 for(const member of members.slice(0,4))assert(money.claimGroupPacket(stale,member).message);
 assert.equal(money.claimGroupPacket(stale,members[0]).error,'你已经领过这个红包了');
 assert.equal(money.claimGroupPacket(stale,members[4]).error,'红包已领完');
 assert.equal(ledger.length,4);assert.equal(messages[0].mediaData.status,'opened');
 assert.equal(ledger.reduce((s,t)=>s+Math.round(t.amount*units),0),100*units);
}
messages=[{id:'same',sessionId:'s',role:'assistant',senderCharacterId:'sender',mediaType:'red_packet',mediaData:{amount:10,count:2,status:'pending',currency:'CNY'}}];ledger=[];
canceledId='same';assert.equal(money.claimGroupPacket(messages[0],{id:'c1',characterId:'c1',name:'成员'}).error,'红包已失效');assert.equal(ledger.length,0);canceledId=undefined;
for(const id of ['c1','c2'])assert(money.claimGroupPacket(messages[0],{id,characterId:id,name:'同名'}).message);
assert.equal(messages[0].mediaData.packetClaims.length,2);assert.equal(ledger.length,2);
messages=[{id:'failed',sessionId:'s',mediaType:'red_packet',mediaData:{amount:10,count:2,status:'pending'}}];fail=true;
assert.equal(money.claimGroupPacket(messages[0],{id:'c',name:'成员',characterId:'c'}).error,'failed');assert(!messages[0].mediaData.claimedBy);fail=false;
console.log('PASS 800 currency allocation runs, five members/four packets, sender claims, stale/repeat/full checks, same-name IDs, failed credit rollback');
const format=load('lib/music-share-format.ts',{}),state=load('lib/state-value-parser.ts',{});
assert.deepEqual(format.parseMusicShareFields('我爱你|王菲'),{musicTitle:'我爱你',musicArtist:'王菲',label:'我爱你|王菲'});
assert.equal(state.parseStateValues('[音乐分享:1999]').cleanText,'[音乐分享:1999]');
assert.equal(state.parseStateValues('[好感:50]').stateValues[0].value,50);
const quote=load('lib/chat-quote-protocol.ts',{}),literal=load('lib/chat-literal-regions.ts',{'./chat-quote-protocol':quote});
const parser=load('lib/rich-message-parser.ts',{'./chat-quote-protocol':quote,'./chat-literal-regions':literal,'./chat-avatar-intent':load('lib/chat-avatar-intent.ts',{'./chat-literal-regions':literal}),'./chat-face-to-face':load('lib/chat-face-to-face.ts',{}),'./music-share-format':format,'./state-value-parser':state,'./action-parser':{stripActionShells:s=>s},'./text-tool-protocol':{stripTextToolDirectives:s=>s},'./wallet-storage':{...wallet,formatCurrencyAmount:(n,c)=>c+n,WALLET_CURRENCIES:['CNY','KRW','JPY','USD']},'./custom-app-chat-directives':{loadCustomAppChatDirectives:()=>[]}});
let result=parser.parseAIResponse('[音乐分享:我爱你|王菲]',[]);assert.equal(result.parts[0].mediaData.musicArtist,'王菲');
result=parser.parseAIResponse('[音乐:我爱你-王菲]',[]);assert.equal(result.parts[0].mediaType,'music');
console.log('PASS canonical music format, numeric titles and old music directive');
(async()=>{
 let saved={id:'song',sessionId:'s',createdAt:'today',mediaData:{musicTitle:'王菲 - 我爱你',musicLastPosition:42}},details=0;
 const matching=load('lib/music-matching.ts',{});
 const binding=load('lib/music-card-data.ts',{'./music-matching':matching,'./music-storage':{loadAllTracks:async()=>[]},'./music-service':{findBestMatch:async(title,artist)=>matching.matchesMusic('我爱你','王菲',title,artist)?{title:'我爱你',artist:'王菲',neteaseResult:{id:1,name:'我爱你',artists:'王菲',duration:0}}:null,getNeteaseSongDetail:async()=>{details++;return{coverUrl:'https://cover',duration:241,name:'我爱你',artists:'王菲'}}},'./chat-storage':{loadChatMessages:()=>[saved],updateMessageMediaData:(id,d)=>{saved={...saved,mediaData:d}}}});
 global.window={dispatchEvent(){}};global.CustomEvent=class{};
 const track=await binding.bindMusicCard(saved);assert.equal(track.id,'netease_1');assert.equal(track.coverUrl,'https://cover');assert.equal(track.duration,241);assert.equal(saved.mediaData.musicLastPosition,42);assert.equal(details,1);
 saved.mediaData.musicCoverUrl=undefined;await binding.bindMusicCard(saved);assert.equal(details,2);assert.equal(saved.mediaData.musicCoverUrl,'https://cover');
 saved={...saved,id:'wrong',mediaData:{musicTitle:'不存在',musicArtist:'王菲'}};assert.equal(await binding.bindMusicCard(saved),null);
 console.log('PASS legacy singer-title resolution, detail cover/duration backfill, existing ID repair, seek position preservation, reject wrong song');
})().catch(e=>{console.error(e);process.exitCode=1});
{
 const group={id:'g',isGroup:true,participantIds:['c1','c2']};
 const targets=load('lib/chat-share-targets.ts',{'./chat-storage':{loadChatSessions:()=>[group,{id:'spectator',isGroup:true,isSpectator:true},{id:'muted',isGroup:true},{id:'single',isGroup:false}],createOrGetSession:id=>({id:'single-'+id})},'./group-admin':{isGroupMuted:s=>s.id==='muted'}});
 assert.deepEqual(targets.chatShareGroups().map(g=>g.id),['g']);
 assert.equal(targets.resolveChatShareSession('groupchat:g').id,'g');
 assert.throws(()=>targets.resolveChatShareSession('groupchat:missing'));
 assert.equal(targets.resolveChatShareSession('c1').id,'single-c1');
 console.log('PASS group share destination and spectator/mute filtering');
}
