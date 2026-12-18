// Exercise the production stranger refresh handler with model/network calls stubbed.
const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
const source=fs.readFileSync('components/ytb/ytb-app.tsx','utf8');
const start=source.indexOf(' async function refreshStreams('),end=source.indexOf('\n }',start)+3;
const code=ts.transpileModule(source.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
async function run(topic){
 const prompts=[],streams=[],ref={current:{channels:[],streams:[]}};
 const handler=new Function('notice','loadVideoState','contentPrompt','contentQuantity','quantityTarget','ref','navigationRef','commit','pruneTransientYtbChannels','generateYtb','makeYtbChannel','ytbId','createStream','initialStudio',`${code};return refreshStreams;`)(()=>{},()=>({videos:[]}),()=>' ',()=>({min:3,max:3}),range=>range.min,ref,{current:{current:{screen:null}}},fn=>{ref.current=fn(ref.current)},x=>x,async(_ch,_prompt,context)=>{prompts.push(context);return{rooms:[{type:'live',name:'测试频道',title:'今日直播',style:'频道原本风格',segments:[{original:'开始'}],comments:[{original:'你好'}]}]}},(id,ownerType,name)=>({id,ownerType,name}),()=>String(prompts.length),async(ch,draft)=>streams.push(draft),{title:'',theme:'',memberIds:[]});
 await handler(true,topic);assert(prompts.length===1);assert.equal(prompts.length,streams.length);return{prompts,streams};
}
(async()=>{
 const custom=await run('  韩国街头美食  ');assert(custom.prompts.every(p=>p.includes('直播风格：韩国街头美食')));assert(custom.streams.every(s=>s.theme==='韩国街头美食'));
 for(const topic of ['', '   ', '随便','随便吧！','随机']){const random=await run(topic);assert(random.prompts.every(p=>p.includes('直播风格：随机')&&!p.includes('用户本批想看的主题')));assert(random.streams.every(s=>s.theme==='频道原本风格'));}
 assert(source.includes('setModal({type:"discover"})'));assert(source.includes('refreshStreams(true,topic,kind,video)'));assert(source.includes('maxLength={500}'));
 console.log('PASS: optional discovery topic reaches channel and live generation; blank/casual requests stay random; discovery refresh opens the topic form.');
})().catch(e=>{console.error(e);process.exitCode=1;});
