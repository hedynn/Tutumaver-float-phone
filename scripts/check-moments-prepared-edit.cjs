// Exercise the real stored post + prepared comment/reply timer, never a paid API.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const esbuild = require("esbuild");
const { JSDOM } = require("jsdom");
require("fake-indexeddb/auto");
const dom = new JSDOM("", { url: "https://fixture.invalid" });
for (const k of ["window","document","localStorage","CustomEvent","StorageEvent","Event"]) global[k] = dom.window[k] ?? dom.window;
window.indexedDB = global.indexedDB;
window.IDBKeyRange = global.IDBKeyRange;
let requests = 0;
global.fetch = async () => {
    requests++;
    return new Response(JSON.stringify({choices:[{message:{role:"assistant",content:"[朋友圈]今天做了一本纸质手册。😊✨[/朋友圈]\n[NPC点赞]访客[/NPC点赞]\n[NPC评论]访客: 颜色很协调。[/NPC评论]\n[接话 1]谢谢！[/接话]"}}]}), {headers:{"Content-Type":"application/json"}});
};
(async () => {
    const result = await esbuild.build({
        stdin:{resolveDir:process.cwd(),contents:`
export {hydrateSettingsDb} from "./lib/settings-db";
export {hydrateKvDb} from "./lib/kv-db";
export {saveCharacters} from "./lib/character-storage";
export {loadBindingConfig,saveBindingConfig,saveApiConfigs} from "./lib/settings-storage";
export {loadMemoryConfig,saveMemoryConfig} from "./lib/memory-storage";
export {hydrateMomentsStorage,saveMomentPosts,loadMomentPosts,loadMomentComments,updateMomentPost,updateMomentComment,deleteMomentPost,loadPendingReactions} from "./lib/moments-storage";
export {triggerAIPost,schedulePublicReactions,runDueReactions,isPreparedPostContentCurrent} from "./lib/moments-engine";`},
        plugins:[{name:"private-test-entry",setup(b){
            b.onLoad({filter:/[/\\]moments-engine\.ts$/},a=>({contents:fs.readFileSync(a.path,"utf8")+"\nexport {triggerAIPost,schedulePublicReactions,runDueReactions,isPreparedPostContentCurrent};",loader:"ts"}));
        }}],bundle:true,platform:"node",jsx:"automatic",write:false,
    });
    const mod={exports:{}};new Function("module","require",result.outputFiles[0].text)(mod,require);const a=mod.exports;
    await a.hydrateKvDb();await a.hydrateSettingsDb();await a.hydrateMomentsStorage();
    const realNow=Date.now;
    let now=realNow();
    Date.now=()=>now;
    try {
        const iso=new Date(now).toISOString();
        const char={id:"artist",name:"阿青",persona:"喜欢城市写生",createdAt:iso,updatedAt:iso};
        a.saveCharacters([char]);
        a.saveApiConfigs([{id:"fixture",provider:"OpenAI",baseUrl:"https://fixture.invalid/v1",apiKey:"fixture",defaultModel:"fixture"}]);
        a.saveBindingConfig({...a.loadBindingConfig(),globalDefaults:{apiConfigId:"fixture"}},false);
        const mem=a.loadMemoryConfig();
        a.saveMemoryConfig({...mem,shortTermTokenBudget:100000,shortTermAllowedSources:{...mem.shortTermAllowedSources,moments:false}});
        for (const [original,edited,ok] of [
            ["今天很好😊","今天很好",true],
            ["今天 😊 很好","今天很好",true],
            ["今天很好 ❤️ 👩🏽‍💻","今天很好",true],
            ["今天很好😊✨","今天很好✨",true],
            ["今天很好！😊","今天很好。",true],
            ["今天很好😊","明天很好",false],
            ["今天很好😊","今天不好",false],
            ["今天很好😊","今天很好😢",false],
            ["今天很好","今天很好😊",false],
            ["😊","😢",false],
            ["今天去🇯🇵","今天去🇺🇸",false],
            ["数量1️⃣","数量2️⃣",false],
            ["不，去😊","不去",false],
            ["版本1.2😊","版本12",false],
            ["可以吗？😊","可以吗",false],
            ["A B😊","AB",false],
            ["记录©","记录",false],
            ["同一个标题","同一个标题",true],
            ["开心😊难过😢","开心难过😊😢",false],
            ["赞成😀\n反对😢","赞成😢\n反对",false],
            ["去\n不去😊","去不去",false],
            ["开心😊\n难过😢","开心\n难过😢",true],
            ["今 天 😊 很好 ❤️","今天很好 ❤️",true],
            ["很好😊。✨","很好✨",true],
            ["😊很好","很好😊",false],
            [undefined,"旧任务损坏",false],
        ]) assert.equal(a.isPreparedPostContentCurrent(original,edited),ok,JSON.stringify([original,edited]));
        const tasks=()=>a.loadPendingReactions();
        const taskFor=(id,type)=>tasks().find(t=>t.postId===id&&t.type===type);
        const posts=()=>a.loadMomentPosts();
        const comments=id=>a.loadMomentComments(id);
        const drain=async task=>{
            now=task.fireAt-1;
            a.runDueReactions();
            assert(taskFor(task.postId,task.type),"must not run early");
            now=task.fireAt;
            a.runDueReactions();
            for(let i=0;i<80&&tasks().some(t=>t.id===task.id);i++)await new Promise(resolve=>setImmediate(resolve));
            assert(!tasks().some(t=>t.id===task.id),"due task must drain");
        };
        await a.triggerAIPost(char.id);
        assert.equal(requests,1);
        const post=posts()[0];
        const p=taskFor(post.id,"prepared_npc");
        assert(p);
        // Actual post editor persistence path, before NPCs have appeared.
        a.updateMomentPost(post.id,{content:"今天做了一本纸质手册。✨"});
        assert.equal(taskFor(post.id,"prepared_npc").fireAt,p.fireAt);
        await drain(p);
        assert.equal(comments(post.id).length,1);
        assert.equal(posts()[0].likes.length,1);
        const reply=taskFor(post.id,"prepared_reply");
        assert(reply);
        const target=comments(post.id)[0];
        // Edit again after the comments appear, before author reply.
        a.updateMomentPost(post.id,{content:"今天做了一本纸质手册"});
        assert.equal(taskFor(post.id,"prepared_reply").fireAt,reply.fireAt);
        await drain(reply);
        assert.equal(comments(post.id).length,2);
        const authorReply=comments(post.id).find(c=>c.authorType==="character");
        assert.equal(authorReply.replyToCommentId,target.id);
        assert.equal(authorReply.content,"谢谢！");
        assert.equal(posts().find(x=>x.id===post.id).content,"今天做了一本纸质手册");
        a.runDueReactions();assert.equal(comments(post.id).length,2);
        const plan="[NPC点赞]访客[/NPC点赞]\n[NPC评论]访客: 好看。[/NPC评论]\n[接话 1]谢谢！[/接话]";
        const fixture=id=>{const p={id,authorType:"character",authorId:char.id,content:"城市写生😊",photoDescription:"街景",createdAt:iso,visibility:[char.id],likes:[]};a.saveMomentPosts([p,...posts()]);a.schedulePublicReactions(p,plan);return p};
        for(const [id,patch] of [["changed-text",{content:"今天下雨"}],["changed-photo",{photoDescription:"晚餐"}],["changed-author",{authorId:"different"}],["emoji-replaced",{content:"城市写生😢"}]]) {
            fixture(id);const t=taskFor(id,"prepared_npc");a.updateMomentPost(id,patch);await drain(t);assert.equal(comments(id).length,0,id);
        }
        const deleted=fixture("deleted");const d=taskFor(deleted.id,"prepared_npc");a.deleteMomentPost(deleted.id);await drain(d);assert.equal(comments(deleted.id).length,0);
        for(const scenario of ["comment-edited","reply-body-edited","photo-auto-attached","reply-text-unchanged"]){
            const p=fixture(scenario);await drain(taskFor(p.id,"prepared_npc"));const reply=taskFor(p.id,"prepared_reply");assert(reply);
            if(scenario==="comment-edited")a.updateMomentComment(comments(p.id)[0].id,{content:"不同的话"});
            if(scenario==="reply-body-edited")a.updateMomentPost(p.id,{content:"改变了主题"});
            if(scenario==="photo-auto-attached")a.updateMomentPost(p.id,{photoUrl:"data:image/png;base64,AA==",photoGenerationStatus:"generated"});
            await drain(reply);
            assert.equal(comments(p.id).length,scenario==="photo-auto-attached"||scenario==="reply-text-unchanged"?2:1,scenario);
        }
        assert.equal(requests,1,"prepared edits must not generate extra API requests");
        console.log("PASS 26 cosmetic/safety cases and actual two-stage deferred delivery, unchanged deadline, stale edits, deletion, comment identity, automatic image attach; 1 mock API call.");
    } finally {Date.now=realNow;}
})().catch(e=>{console.error(e);process.exitCode=1});
