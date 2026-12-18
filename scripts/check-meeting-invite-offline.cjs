const assert = require("node:assert/strict");
const fs = require("node:fs");
const {transformSync} = require("esbuild");
const src = fs.readFileSync("components/chat/chat-room.tsx","utf8");
function code(from, to) {
  const start = src.indexOf(from), end = src.indexOf(to,start+from.length);
  assert(start>=0 && end>start);
  return transformSync(src.slice(start,end), {loader:"ts"}).code;
}
const action = code("    const handleMeetingInviteAction =", "    // 线下 XML 构造");
const mode = code("    const switchOfflineMode =", "    const toggleTheaterMode");
const invite={id:"in-1",mediaType:"meeting_invite",mediaData:{meetingInviteTitle:"周末见",meetingInviteDescription:"在门口见",meetingInviteCharacterName:"温蕴秋"}};
const turns=[{id:"old",assistantContent:"已存在的线下内容"}];
function setup(opts={}) {
  const calls={messages:[],modes:[],ensures:[],notices:[],sends:[],turns:[],cancelled:[]};
  let rows=[structuredClone(invite)];
  const noop=()=>{};
  const args={
    session:{id:"chat-mom",contactId:"mom",isGroup:false}, offlineSceneBusy:false, offlineMode:false, isGenerating:false,isOfflineGenerating:false,
    loadChatMessages:id=>{assert.equal(id,"chat-mom");return rows},
    updateMessageMediaData:(id,data)=>{calls.messages.push(data);rows=rows.map(row=>row.id===id?{...row,mediaData:data}:row)},
    setMessages:apply=>{rows=apply(rows)},showChatToast:text=>calls.notices.push(text),handleSendText:(...args)=>calls.sends.push(args),
    ensureChatOfflineScene:(...args)=>calls.ensures.push(args),scrollRef:{current:{scrollTop:75}},onlineReturnRef:{},isNearBottomRef:{current:false},
    cancelFollowUp:id=>calls.cancelled.push(id),setShowPlusMenu:noop,setShowEmojiPanel:noop,setShowStickerPanel:noop,setRichModal:noop,
    setQuotingMessage:noop,setActiveOfflineTarget:noop,loadChatOfflineTurns:()=>turns,setOfflineTurns:value=>calls.turns.push(value),
    setOfflineVisibleCount:noop,OFFLINE_INITIAL_LOAD:8,CHAT_OFFLINE_MODE_PREFIX:"offline:",
    kvSet:(...args)=>calls.modes.push(args),setOfflineMode:value=>calls.modes.push(value),...opts,
  };
  const f=new Function(...Object.keys(args),action+mode+"\nreturn {handleMeetingInviteAction,toggleOfflineMode}")( ...Object.values(args));
  return {...f,calls,args};
}
const accepted=setup();
accepted.handleMeetingInviteAction(invite,"accept");
assert.deepEqual(accepted.calls.modes,[["offline:chat-mom","1"],true]);
assert.deepEqual(accepted.calls.ensures,[["chat-mom","mom"]]);
assert.equal(accepted.calls.turns[0],turns);
assert.deepEqual(accepted.calls.cancelled,["chat-mom"]);
assert.equal(accepted.args.onlineReturnRef.current.top,75);
assert.equal(accepted.calls.messages[0].meetingInviteStatus,"accepted");
assert.equal(accepted.calls.messages[0].meetingInviteDescription,"在门口见");
assert(!accepted.calls.messages[0].meetingInviteStorySessionId);
assert.equal(accepted.calls.sends.length,0);
accepted.handleMeetingInviteAction(invite,"accept");
assert.equal(accepted.calls.messages.length,1);
assert.equal(accepted.calls.ensures.length,1);
for(const opts of [{isGenerating:true},{offlineSceneBusy:true},{session:{id:"wrong",isGroup:true}},{loadChatMessages:()=>[]}]) {
  const blocked=setup(opts); blocked.handleMeetingInviteAction(invite,"accept");
  assert.deepEqual(blocked.calls.messages,[]); assert.deepEqual(blocked.calls.modes,[]);assert.deepEqual(blocked.calls.ensures,[]);
}
const alreadyOffline=setup({offlineMode:true});
alreadyOffline.handleMeetingInviteAction(invite,"accept");
assert.deepEqual(alreadyOffline.calls.modes,[]);
assert.equal(alreadyOffline.calls.messages[0].meetingInviteStatus,"accepted");
const declined=setup();declined.handleMeetingInviteAction(invite,"decline");
assert.deepEqual(declined.calls.modes,[]);
assert.equal(declined.calls.messages[0].meetingInviteStatus,"declined");
assert.deepEqual(declined.calls.sends,[["不同意",{autoReply:true}]]);
const toggle=setup({offlineMode:true});toggle.toggleOfflineMode();
assert.deepEqual(toggle.calls.modes,[["offline:chat-mom","0"],false]);
assert(!/createOrGetStorySession|saveStoryLaunchTarget|open-app/.test(action));
console.log("PASS: accepts into same chat offline without generation or story branch; keeps turns, ignores stale taps, and preserves decline/manual toggle");
