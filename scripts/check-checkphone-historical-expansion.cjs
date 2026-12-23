// Pure local persistence shaping for all expanded sections; no network.
const assert=require("node:assert/strict"),fs=require("node:fs"),ts=require("typescript");
const compilerOptions={target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS};
const date={};new Function("exports",ts.transpileModule(fs.readFileSync("lib/checkphone-record-date.ts","utf8"),{compilerOptions}).outputText)(date);
const out={};new Function("exports","require",ts.transpileModule(fs.readFileSync("lib/checkphone-historical-run.ts","utf8"),{compilerOptions}).outputText)(out,id=>{assert.equal(id,"./checkphone-record-date");return date;});
const {appendCheckPhoneHistoricalRun:merge,supportsCheckPhoneHistoricalRun:supports,checkPhoneHistoricalDayFromId:day}=out;
const p={start:"2026-11-01",end:"2026-11-30"},dated="2026-11-10",late="2026-12-01";
const r=(app,old,incoming)=>merge(app,old?{payload:old}:null,incoming,p);
const existing={id:"old",title:"旧条目",body:"保留",caption:"保留",createdAt:"2026-12-01"};
const profile={name:"现有角色",handle:"旧账号"};
const titles=(x)=>x.map(r=>r.title);
const video={id:"old",title:"普通手工视频",upName:"本地频道",channelName:"本地频道",visualDescription:"纸张纹理",createdAt:dated};
for(const id of ["notes","browser","photos","reddit","douban","bilibili","youtube","steam","reading","music","douyin","instagram","xiaohongshu","weibo","email","shopping","chat","messages","phone","assets","takeout","telegram"])assert.equal(supports(id),true,id);
for(const id of ["x"])assert.equal(supports(id),false,id);
let q=r("bilibili",{watchHistory:[existing],favorites:[existing]},{watchHistory:[video,{...video,title:"越界",createdAt:late}],favorites:[video]});
assert.equal(q.added,2);assert.equal(q.rejected,1);assert.equal(q.payload.watchHistory[0],existing);assert.notEqual(q.payload.watchHistory[1].id,q.payload.favorites[1].id);
q=r("youtube",{watchHistory:[existing],watchLater:[existing],likedVideos:[existing],nativeRefs:[{id:"actual"}],liveFeelings:{saved:1},profile},
 {watchHistory:[{...video,videoId:"actual",liveId:"actual",cover:"file"}],watchLater:[video],likedVideos:[video],nativeRefs:[{id:"invented"}],profile:{}});
assert.equal(q.added,3);assert.equal(q.payload.nativeRefs[0].id,"actual");assert.deepEqual(q.payload.liveFeelings,{saved:1});assert.equal(q.payload.profile,profile);
assert.equal(q.payload.watchHistory[1].videoId,undefined);assert.equal(q.payload.watchHistory[1].liveId,undefined);assert.equal(q.payload.watchLater.length,2);assert.equal(q.payload.likedVideos.length,2);assert.equal(q.payload.watchLater[1].videoId,undefined);assert.notEqual(q.payload.watchLater[1].id,q.payload.likedVideos[1].id);
q=r("steam",{profile,recentlyPlayed:[existing],library:[{id:"g",title:"现有游戏",progressPercent:85}],wishlist:[existing]},
 {recentlyPlayed:[{id:"g",title:"新玩法",note:"另一关",lastPlayedAt:dated},{id:"x",title:"现有游戏",lastPlayedAt:dated,progressPercent:1}],library:[{id:"g",title:"现有游戏",lastPlayedAt:dated,progressPercent:12},{id:"l",title:"旧库新游戏",lastPlayedAt:dated}],wishlist:[{id:"n",title:"想玩旧游戏"},{id:"dup",title:"新玩法"}]});
assert.equal(q.payload.library[0].progressPercent,85);assert.equal(q.payload.profile,profile);assert.equal(q.added,3);assert.equal(q.payload.recentlyPlayed.length,2);assert.equal(q.payload.library.length,2);assert.equal(q.payload.wishlist.length,2);
const book={id:"old-book",title:"老书",author:"作者",progressLabel:"80%"};
q=r("reading",{profile,currentBooks:[book],libraryBooks:[],highlights:[existing],notes:[]},{
 currentBooks:[{...book,id:"model",progressLabel:"20%"}],
 libraryBooks:[{id:"new",title:"另一册",author:"作者乙",progressLabel:"30%"}],
 highlights:[{id:"highlight",bookId:"new",quote:"摘录",chapterLabel:"一",note:"旧想法"}],
 notes:[{id:"a",bookId:"model",title:"旧书旧笔记",body:"当时的想法。",updatedLabel:dated},
 {id:"b",bookId:"new",title:"另一本的笔记",body:"写出索引。",updatedLabel:dated},
 {id:"orphan",bookId:"none",title:"孤立",body:"不落库",updatedLabel:dated}],
});
assert.equal(q.added,4);assert.equal(q.payload.currentBooks[0],book);assert.equal(q.payload.notes[0].bookId,book.id);assert.equal(q.payload.notes[1].bookId,q.payload.libraryBooks[0].id);
assert.equal(q.payload.libraryBooks[0].progressLabel,"未记录");assert.equal(q.payload.highlights[1].bookId,q.payload.libraryBooks[0].id);assert.deepEqual(q.payload.highlights[1].historicalPeriod,p);
const track={id:"t1",title:"旧歌一首",artist:"某人"};
q=r("music",{profile,recentTracks:[{...track,id:"real-old"}],likedTracks:[],playlists:[],nowPlayingTrackId:"real-old"},{
 recentTracks:[track,{id:"t2",title:"另一首",artist:"某二"}],likedTracks:[{id:"favorite",title:"喜欢的一首",artist:"某三"}],playlists:[{id:"list",title:"那时常听",trackIds:["t1","t2","favorite","dangling"]}],nowPlayingTrackId:"t2",
});
assert.equal(q.added,3);assert.equal(q.payload.nowPlayingTrackId,"real-old");assert.equal(q.payload.likedTracks.length,1);assert.equal(q.payload.likedTracks[0].liked,true);assert.equal(q.payload.playlists[0].trackIds[2],q.payload.likedTracks[0].id);assert.equal(q.payload.playlists[0].trackIds[0],"real-old");
assert.equal(q.payload.playlists[0].trackIds[1],q.payload.recentTracks[1].id);assert.deepEqual(q.payload.recentTracks[1].historicalPeriod,p);
assert.equal(q.payload.recentTracks[1].createdAt,undefined);
const comments=[
 {id:"old",text:"当时评论",createdAt:"2026-11-11"},
 {id:"future",text:"后来评论",createdAt:late},
 {id:"early",text:"帖子前评论",createdAt:"2026-11-02"},
 {id:"reply",text:"当时回复",replyToCommentId:"old",createdAt:"2026-11-12"},
 {id:"orphan",text:"未来目标",replyToCommentId:"future",replyTo:"未来账号",createdAt:"2026-11-12"},
];
for(const [app,section] of [["douyin","works"],["instagram","posts"]]){
 q=r(app,{profile,[section]:[existing]},{[section]:[{id:"post",title:"纸张",caption:"当时做的整理",createdAt:dated,comments}],profile:{}});
 const outRow=q.payload[section][1];
 assert.equal(q.payload.profile,profile);assert.equal(q.added,1);assert.equal(q.rejected,2);
 assert.equal(outRow.comments[1].replyToCommentId,outRow.comments[0].id);assert.equal(outRow.comments[2].replyToCommentId,undefined);
 assert.equal(outRow.comments[2].replyTo,undefined);assert.equal(day(outRow.comments[0].id),"2026-11-11");
}
for(const [app,section] of [["xiaohongshu","homeNotes"],["weibo","homePosts"]]){
 q=r(app,{profile,[section]:[existing],messageThreads:[existing]},{
  profile:{name:"新资料不能覆盖"},messageThreads:[{id:"new"}],[section]:[{id:"post",title:"纸张",authorName:"某人",body:"当时做的整理",commentCount:15,comments:[{id:"old",authorName:"朋友",text:"旧评"},{id:"reply",authorName:"角色",text:"回复",replyToCommentId:"old"},{id:"cross",authorName:"朋友",text:"孤立",replyToCommentId:"别帖"},{id:"cycle",authorName:"朋友",text:"自链接",replyToCommentId:"cycle"}]}],
 });
 const outRow=q.payload[section][1];
 assert.equal(q.payload.profile,profile);assert.equal(q.payload.messageThreads[0],existing);assert.equal(q.added,1);
 assert.equal(outRow.comments.length,4);assert.equal(outRow.commentCount,15);assert.equal(outRow.comments[1].replyToCommentId,outRow.comments[0].id);assert.equal(outRow.comments[2].replyToCommentId,undefined);assert.equal(outRow.comments[3].replyToCommentId,undefined);assert.equal(outRow.createdAt,undefined);assert.deepEqual(outRow.comments[0].historicalPeriod,p);assert.deepEqual(outRow.historicalPeriod,p);
}
q=r("email",null,{emails:[{id:"e",subject:"小社团通讯",body:"来信样例 example@example.org",senderAddress:"someone@example.net",recipientLabel:"私人",timeLabel:dated,starred:true,attachmentLabel:"活动资料.pdf"},{id:"otp",subject:"验证码",body:"不得留下",timeLabel:dated}]});
assert.equal(q.added,1);assert.equal(q.payload.emails[0].senderAddress,"someone@example.net");assert.match(q.payload.emails[0].body,/example@example.org/);assert.equal(q.payload.emails[0].starred,true);assert.equal(q.payload.emails[0].attachmentLabel,"活动资料.pdf");
q=r("shopping",{stats:{pendingCount:1},orders:[existing],cartItems:[existing],recentlyViewed:[],savedItems:[]},{
 orders:[{id:"forged"}],cartItems:[{id:"native"}],recentlyViewed:[{id:"b",title:"纸盒",merchantLabel:"文具铺"}],savedItems:[{id:"s",title:"册子",merchantLabel:"书店"}],
});
assert.equal(q.added,2);assert.equal(q.payload.orders[0],existing);assert.equal(q.payload.cartItems[0],existing);assert.deepEqual(q.payload.savedItems[0].historicalPeriod,p);
assert(!r("shopping",null,{orders:[existing],cartItems:[existing]}).payload.orders.length);
assert.equal(r("shopping",q.payload,{recentlyViewed:[{id:"x",title:"纸盒",merchantLabel:"文具铺"}]}).added,0);
console.log("PASS all 11 expanded local histories: in-range dates, refs/IDs, no future comments, no native writes/payment/DM imports, current data preserved, period-only rows stay undated.");
