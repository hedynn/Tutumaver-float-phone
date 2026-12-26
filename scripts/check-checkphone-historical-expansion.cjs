// Pure local persistence shaping for all expanded sections; no network.
const assert=require("node:assert/strict"),fs=require("node:fs"),ts=require("typescript");
const compilerOptions={target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS};
const date={};new Function("exports",ts.transpileModule(fs.readFileSync("lib/checkphone-record-date.ts","utf8"),{compilerOptions}).outputText)(date);
const out={};new Function("exports","require",ts.transpileModule(fs.readFileSync("lib/checkphone-historical-run.ts","utf8"),{compilerOptions}).outputText)(out,id=>{assert.equal(id,"./checkphone-record-date");return date;});
const {appendCheckPhoneHistoricalRun:merge,supportsCheckPhoneHistoricalRun:supports,checkPhoneHistoricalDayFromId:day}=out;
const p={start:"2026-11-01",end:"2026-11-30"},dated="2026-11-10",late="2026-12-01";
const policy={allowNpcName:n=>!!n&&!["用户","角色","真实好友"].includes(n),allowGroupName:n=>!!n&&n!=="真实群",isOwnerName:n=>n==="角色"};
const r=(app,old,incoming)=>merge(app,old?{payload:old}:null,incoming,p,policy);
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
assert.equal(q.payload.library[0].progressPercent,85);assert.equal(q.payload.profile,profile);assert.equal(q.added,5);assert.equal(q.payload.recentlyPlayed.length,3);assert.equal(q.payload.library.length,2);assert.equal(q.payload.wishlist.length,3);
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
assert.equal(q.payload.libraryBooks[0].progressLabel,"30%");assert.equal(q.payload.highlights[1].bookId,q.payload.libraryBooks[0].id);assert.deepEqual(q.payload.highlights[1].historicalPeriod,p);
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

const contactMsg=(id,authorName,direction,timeLabel=dated)=>({id,authorName,direction,timeLabel,text:"消息"+id});
const inbox={id:"dm",name:"虚拟好友",type:"direct",tagLabel:"私信",unread:true,messages:[
 contactMsg("1","虚拟好友","incoming"),contactMsg("2","角色","outgoing","2026-11-11 20:20"),
 contactMsg("3","用户","incoming"),contactMsg("4","真实好友","incoming"),contactMsg("5","虚拟好友","incoming",late)]};
for (const app of ["xiaohongshu","weibo"]){
 const section=app==="xiaohongshu"?"homeNotes":"homePosts";
 const incoming={profile:{name:"角色昵称",bio:"正常简介",followerCount:100},messageOverview:{likesCount:23},messageThreads:[inbox], [section]:[{id:"newpost",authorName:"博主",title:"标题",body:"正文",comments:[]}]};
 if(app==="weibo")incoming.trendingTopics=[{id:"topic",title:"热搜",summary:"内容",relatedPostIds:["newpost","dangling"]}];
 const q=r(app,null,incoming);
 assert.equal(q.payload.profile,incoming.profile);assert.equal(q.payload.messageOverview,incoming.messageOverview);
 const dm=q.payload.messageThreads[0];assert.equal(dm.messages.length,2);assert.equal(dm.unread,true);
 assert.equal(dm.messages[1].timeLabel,"2026-11-11 20:20");
 if(app==="weibo")assert.deepEqual(q.payload.trendingTopics[0].relatedPostIds,[q.payload.homePosts[0].id]);
 const repeat=r(app,q.payload,incoming);assert.equal(repeat.added,0);
 const older=r(app,q.payload,{profile:{name:"另一个"},messageThreads:[{...inbox,messages:[contactMsg("6","虚拟好友","incoming","2026-11-09")]}]});
 assert.equal(older.payload.messageThreads[0].messages[0].text,"消息6");assert.equal(older.payload.profile,q.payload.profile);
}
const newBook={id:"old-book",title:"新书",author:"作者",progressLabel:"38%",status:"reading"};
q=r("reading",null,{profile,currentBooks:[newBook],libraryBooks:[],highlights:[],notes:[]});
assert.equal(q.payload.profile,profile);assert.equal(q.payload.currentBooks[0].progressLabel,"38%");assert.equal(q.payload.currentBooks[0].status,"reading");
const cart={id:"cart",title:"旧纸",merchantLabel:"纸店",quantityLabel:"2",priceLabel:"8"};
const shopOrder={id:"order",timeLabel:dated,statusLabel:"待发货",merchantLabel:"纸店",totalLabel:"8",summary:"纸单",items:[{id:"one",title:"纸"}],paymentRequestId:"do-not-import",notifyRecipient:true};
q=r("shopping",null,{cartItems:[cart],orders:[shopOrder]});
assert.equal(q.added,2);assert.equal(q.payload.cartItems[0].quantityLabel,"2");assert.equal(q.payload.orders[0].statusLabel,"待发货");
assert(!q.payload.orders[0].paymentRequestId);assert(!q.payload.orders[0].notifyRecipient);
const nextCart=r("shopping",q.payload,{cartItems:[{...cart,quantityLabel:"99"}]});
assert.equal(nextCart.added,0);assert.equal(nextCart.payload.cartItems[0].quantityLabel,"2");
const group={id:"g",name:"折纸",updatedAt:dated};
const topic={id:"t",groupName:"折纸",title:"贴",body:"正文",createdAt:dated,comments:[]};
q=r("douban",null,{profile,activities:[],myGroups:[group],repliedTopics:[topic],publishedTopics:[topic]});
assert.equal(q.added,3);assert.equal(q.payload.myGroups.length,1);assert.equal(q.payload.repliedTopics.length,1);assert.notEqual(q.payload.repliedTopics[0].id,q.payload.publishedTopics[0].id);
console.log("PASS first snapshot profiles, social inbox dates and identities, trend references, reading progress, historical local cart/order and Douban legacy sections.");

// An emptied but still existing snapshot is equivalent to a first generation
// for virtual current-state display, but existing nonempty later state wins.
const emptyReading={profile,currentBooks:[],libraryBooks:[],notes:[],highlights:[]};
const recoveredReading=r("reading",emptyReading,{profile,currentBooks:[newBook],libraryBooks:[newBook],notes:[],highlights:[]});
assert.equal(recoveredReading.payload.currentBooks.length,1);
assert.equal(recoveredReading.payload.libraryBooks.length,1);
assert.equal(recoveredReading.payload.currentBooks[0].id,recoveredReading.payload.libraryBooks[0].id);
assert.equal(recoveredReading.payload.currentBooks[0].progressLabel,"38%");
const emptiedShop=r("shopping",{cartItems:[],orders:[],savedItems:[],recentlyViewed:[],recommendations:[]},{cartItems:[cart]});
assert.equal(emptiedShop.payload.cartItems[0].historicalCartArchive,undefined);
const laterShop=r("shopping",{cartItems:[],orders:[shopOrder],savedItems:[],recentlyViewed:[],recommendations:[]},{cartItems:[cart]});
assert.equal(laterShop.payload.cartItems[0].historicalCartArchive,true);
for(const app of ["xiaohongshu","weibo"]){
 const a={...contactMsg("a","虚拟好友","incoming","2026-11-10 10:00"),text:"收到"};
 const b={...a,id:"b",timeLabel:"2026-11-10 17:00"};
 const response={profile:{name:"角色昵称"},messageThreads:[{...inbox,messages:[a,b]}]};
 const first=r(app,null,response);
 assert.equal(first.payload.messageThreads[0].messages.length,2);
 assert.equal(r(app,first.payload,response).added,0);
 assert.equal(r(app,first.payload,{...response,messageThreads:[{...inbox,messages:[{...a,id:"c",timeLabel:"2026-11-10"}]}]}).added,0);
}
const orderedComments={id:"post",caption:"图",imageDescription:"书",createdAt:"2026-11-10 18:00",comments:[
 {id:"early",authorName:"网友",text:"尚未发帖",createdAt:"2026-11-10 09:00"},
 {id:"a",authorName:"网友",text:"第一条",createdAt:"2026-11-10 19:00",replyToCommentId:"b"},
 {id:"b",authorName:"作者",text:"第二条",createdAt:"2026-11-10 20:00",replyToCommentId:"a"}
]};
const chrono=r("instagram",null,{profile:{name:"角色"},posts:[orderedComments],highlights:[]});
assert.equal(chrono.payload.posts[0].comments.length,2);
assert.equal(chrono.payload.posts[0].comments[0].replyToCommentId,undefined);
assert.equal(chrono.payload.posts[0].comments[1].replyToCommentId,chrono.payload.posts[0].comments[0].id);
console.log("PASS emptied snapshot initialization, archive/current cart split, same-day distinct DMs, and known comment clock/reply chronology.");
