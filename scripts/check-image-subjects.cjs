// Exercise the actual provider request, references and prompt assembly without network.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
let read=[],requests=[];const cache={};const png='data:image/png;base64,aGVsbG8=';
const mocks={
 './settings-storage':{resolveUserIdentity:()=>({id:'user',name:'U'})},
 './chat-asset-storage':{getChatImageFromIndexedDB:async id=>{read.push(id);return png;}},
 './character-storage':{loadCharacters:()=>[{id:'char',name:'C'}]},
 './media-cache-storage':{storeMediaBlob:async()=> 'media://test'},
 './android-native-api':{isAndroidNativeApi:()=>false,fetchExternalApi:async(url,init)=>{requests.push({url,body:init.body});return new Response(JSON.stringify({data:[{b64_json:'aGVsbG8='}]}),{headers:{'Content-Type':'application/json'}});}},
};
function load(name){if(cache[name])return cache[name];const mod={exports:{}};const code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../lib',name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;new Function('require','module','exports',code)(id=>mocks[id]||(id.startsWith('./')?load(id.slice(2)):require(id)),mod,mod.exports);return cache[name]=mod.exports;}
(async()=>{
 const service=load('image-generation-service');const settings={enabled:true,provider:'openai',baseUrl:'https://example.invalid/v1',apiKey:'TEST',model:'image',requestMode:'direct',extraPrompt:'style',characterReferences:{char:{assetId:'CHAR_IMAGE',featurePrompt:'CHAR_FEATURE',enabled:true}},userReferences:{user:{assetId:'USER_IMAGE',featurePrompt:'USER_FEATURE',enabled:true}}};
 const run=async options=>{read=[];const before=requests.length;const result=await service.generateImageFromConfiguredApi({userInitiated:true,description:'合照测试',characterId:'char',useReferenceImage:true,settings,...options});assert.equal(requests.length,before+1);return result.prompt;};
 let prompt=await run({includeUserReference:true,userReferenceMode:'solo'});assert.deepEqual(read,['USER_IMAGE']);assert(prompt.includes('USER_FEATURE'));assert(!prompt.includes('CHAR_FEATURE'));assert(prompt.includes('User单人'));assert(requests.at(-1).body instanceof FormData);assert.equal(requests.at(-1).body.getAll('image').length,1);
 prompt=await run({characterId:"",appId:"story",includeUserReference:true,userReferenceMode:"solo"});assert.deepEqual(read,["USER_IMAGE"]);assert(prompt.includes("User单人")&&!prompt.includes("CHAR_FEATURE"));
 prompt=await run({includeUserReference:true,userReferenceMode:'duo'});assert.deepEqual(read,['CHAR_IMAGE','USER_IMAGE']);assert(prompt.includes('CHAR_FEATURE')&&prompt.includes('USER_FEATURE'));assert.equal(requests.at(-1).body.getAll('image[]').length,2);assert(prompt.includes('第1张参考图 = 角色'));assert(prompt.includes('第2张参考图 = 用户'));
 prompt=await run({});assert.deepEqual(read,['CHAR_IMAGE']);assert(prompt.includes('CHAR_FEATURE'));assert(!prompt.includes('USER_FEATURE'));
 prompt=await run({includeUserReference:true,omitCharacterReference:true,userReferenceMode:'duo'});assert.deepEqual(read,[]);assert(!prompt.includes('CHAR_FEATURE')&&!prompt.includes('USER_FEATURE'));
 // Legacy includeUserReference callers default to safe User solo, never a silent duo.
 prompt=await run({includeUserReference:true});assert.deepEqual(read,['USER_IMAGE']);
 // NovelAI uses the same subject identity rules; no reference-image loading.
 const nai={...settings,provider:'novelai',novelai:{apiKey:'TEST',requestMode:'direct',presets:[{id:'p',positivePrompt:'style'}],activePresetId:'p'}};
 read=[];const r=await service.generateImageFromConfiguredApi({userInitiated:true,description:'solo',characterId:'char',includeUserReference:true,userReferenceMode:'solo',settings:nai});assert(r.prompt.includes('USER_FEATURE'));assert(!r.prompt.includes('CHAR_FEATURE'));assert.deepEqual(read,[]);
 const before=requests.length;await service.generateImageFromConfiguredApi({description:'no automatic calls',settings});assert.equal(requests.length,before);
 console.log('PASS image subjects: OpenAI multipart roles/order, User solo, duo, default character, pure strangers, legacy callers, NovelAI, no automatic requests.');
})().catch(e=>{console.error(e);process.exitCode=1;});
