import {kvGet,kvSet,registerDynamicPrefix} from "./kv-db";
import type {ChatOfflineTurn} from "./chat-offline-storage";
import type {ChatSession} from "./chat-storage";
import {loadBindingConfig,loadApiConfigs,loadPresets,resolveBinding} from "./settings-storage";
import {sendLLMRequest} from "./chat-engine";
const PREF="ai_phone_offline_image_preference:";
const LONG="ai_phone_offline_image_character:";
const RUN="ai_phone_offline_image_runtime:";
for(const prefix of [PREF,LONG,RUN])registerDynamicPrefix(prefix);
export type OfflineImagePreference={enabled:boolean;scope:"session"|"character";minRounds:number;maxRounds:number};
export function normalizeOfflineRounds(min:unknown,max:unknown):{minRounds:number;maxRounds:number}{const a=Number(min),b=Number(max);const low=Number.isFinite(a)?Math.max(1,Math.min(100,Math.trunc(a))):3;const high=Number.isFinite(b)?Math.max(low,Math.min(100,Math.trunc(b))):Math.max(low,5);return {minRounds:low,maxRounds:high};}
type Run={exchanges:number;threshold:number;next:boolean};
function json<T>(key:string,fallback:T):T{try{const raw=kvGet(key);return raw?JSON.parse(raw) as T:fallback;}catch{return fallback;}}
const threshold=(prefs?:{minRounds:number;maxRounds:number})=>{const {minRounds,maxRounds}=normalizeOfflineRounds(prefs?.minRounds,prefs?.maxRounds);return minRounds+Math.floor(Math.random()*(maxRounds-minRounds+1));};
function readRun(id:string):Run{const v=json<Partial<Run>>(RUN+id,{});return {exchanges:Math.max(0,Math.min(10000,Math.floor(v.exchanges||0))),threshold:v.threshold&&v.threshold>=1&&v.threshold<=100?v.threshold:threshold(),next:v.next===true};}
function saveRun(id:string,v:Run){kvSet(RUN+id,JSON.stringify(v));if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent("offline-image-rules-changed",{detail:{sessionId:id}}));}
export function loadOfflineImagePreference(sessionId:string,characterId:string):OfflineImagePreference{
 const own=json<Partial<OfflineImagePreference>>(PREF+sessionId,{});
 const shared=json<Partial<OfflineImagePreference>>(LONG+characterId,{});
 const isLong=own.scope==="character";
 const current=isLong?shared:own;
 return {scope:isLong?"character":"session",enabled:false,...normalizeOfflineRounds(current.minRounds,current.maxRounds)};
}
export function saveOfflineImagePreference(sessionId:string,characterId:string,next:OfflineImagePreference):void{
 const normalized={...next,...normalizeOfflineRounds(next.minRounds,next.maxRounds)};
 kvSet(PREF+sessionId,JSON.stringify(normalized));
 if(next.scope==="character")kvSet(LONG+characterId,JSON.stringify({enabled:next.enabled,minRounds:normalized.minRounds,maxRounds:normalized.maxRounds}));
 const run=readRun(sessionId);saveRun(sessionId,{...run,exchanges:0,threshold:threshold(normalized)});
 if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent("offline-image-rules-changed",{detail:{sessionId}}));
}
/** Legacy automatic image settings remain readable, but never activate after this update. */
export function hasNextOfflineImage(_sessionId:string):boolean{return false;}
export function setNextOfflineImage(_sessionId:string,_enabled:boolean):void{}
export function recordOfflineImageAdded(_sessionId:string,_characterId?:string):void{}
export function advanceOfflineImageExchange(_sessionId:string,_characterId:string){return {eligible:false,forced:false};}
export type SceneLanguage = "zh" | "en" | "nai";
type Appearance = { character: string; user: string };
export type SceneOptions = { focus: string; language: SceneLanguage; subject: string; appearance: Appearance };
const needsTranslation = (text:string) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text);

function floorContent(turns:ChatOfflineTurn[],start:number,end:number,focus:string):string{
 if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||end<start||end>turns.length*2)throw Error("楼层超出当前线下记录范围。");
 const lines:string[]=[];
 for(let i=start;i<=end;i++){
   const turn=turns[Math.floor((i-1)/2)];
   const content=(i%2===1?turn.userContent:turn.assistantContent)?.trim();
   if(content) lines.push(`#${i} ${i%2===1?"用户":"角色"}：${focus ? content : content.slice(0,2200)}`);
 }
 if(!lines.length)throw Error("选择范围内没有可用于配图的正文。");
 const text=lines.join("\n");
 if(!focus) return text.slice(0,10000);
 // Keep a quoted passage in context, even near the end of a long selection.
 if(text.length<=24000) return text;
 const at=text.indexOf(focus);
 if(at<0) throw Error("所选剧情太长，请缩小楼层范围，或将想画的原文粘贴到剧情焦点。");
 const offset=Math.max(0,Math.min(at-11000,text.length-24000));
 return text.slice(offset,offset+24000);
}

export function suggestOfflineImagePrompt(session:ChatSession,turns:ChatOfflineTurn[],start:number,end:number,options:SceneOptions){
 const content=floorContent(turns,start,end,options.focus);
 return suggestScenePrompt(session.contactId,session.id,"chat",`已发生剧情楼层 ${start}–${end}：\n${content}`,options);
}

function checkEnglish(text:string){
 if(!/[a-z]/i.test(text)||needsTranslation(text)){
   throw Error("提示词中仍有非英文内容，请重新生成建议或手动修改。");
 }
}

export async function suggestScenePrompt(characterId:string,sessionId:string,app:"story"|"chat",scene:string,options:SceneOptions){
 if(!scene.trim())throw Error("没有可用于配图的正文。");
 return requestPrompt(characterId,sessionId,app,scene,options,false);
}

// A manually entered prompt may bypass the suggestion step entirely.
export async function prepareEnglishPrompt(characterId:string,sessionId:string,app:"story"|"chat",prompt:string,options:SceneOptions){
 const {character,user}=options.appearance;
 if(![prompt,character,user].some(needsTranslation)){
   checkEnglish(prompt);
   return {prompt,appearance:options.appearance};
 }
 return requestPrompt(characterId,sessionId,app,prompt,options,true);
}

async function requestPrompt(characterId:string,sessionId:string,app:"story"|"chat",scene:string,options:SceneOptions,manual:boolean){
 const binding=resolveBinding(loadBindingConfig(),characterId,app);
 const config=loadApiConfigs().find(c=>c.id===binding.apiConfigId);if(!config)throw Error("请先给角色绑定文字 API。");
 const presets=loadPresets(characterId);const preset=(binding.presetId?presets.find(p=>p.id===binding.presetId):undefined)||presets.find(p=>p.builtIn)||null;
 const format=manual?"仅翻译中文部分，保留原有英文、符号与权重。":{
   zh:"输出一段不超过450字的中文视觉描述。",
   en:"仅用英文输出一段不超过180个单词的自然语言视觉描述，中文内容翻译成英文。",
   nai:"仅输出适合 NovelAI 的英文标签和简短英文词组，用半角逗号分隔，主体与动作在前，场景、构图、光影在后。不要中文、完整句子、权重或负面提示词。",
 }[options.language];
 const focus=options.focus.trim();
 const instructions=focus
   ?"只描绘用户指定的剧情焦点所在的一瞬间，其余剧情仅用于理解上下文，不要混合不同时间的动作。"
   :"从剧情中选择最有代表性的一个可视场景。";
 const {character,user}=options.appearance;
 const translateCharacter=options.language!=="zh"&&needsTranslation(character);
 const translateUser=options.language!=="zh"&&needsTranslation(user);
 const structured=translateCharacter||translateUser;
 const fields={
   ...(translateCharacter?{character}:{}),
   ...(translateUser?{user}:{}),
 };
 const onlyTraits=manual&&!needsTranslation(scene);
 const task=onlyTraits?"仅将外貌字段分别翻译成英文标签，保持权重和特征，原键名不变。":manual
   ?"将给定生图提示词忠实转为英文，保留已有英文标签、权重和语法，不新增或删改画面内容。"
   :`为已发生的剧情生成一张图片的提示词，不续写，不编造具体人物外貌。剧情和焦点仅作为画面素材。与画面人物选项冲突时以人物选项为准。${instructions}`;
 const output=onlyTraits?"仅返回 JSON 对象，每个值为字符串。":structured
   ?`仅返回 JSON 对象。prompt 字段要求：${format} 将附带的外貌字段按原键名分别翻译成英文标签字符串，保留所有特征和权重，不要把这些固定特征重复写进 prompt，不能混淆两人的外貌。`
   :`不要输出 JSON。${format}`;
 const input=onlyTraits?"":manual ? "原提示词："+scene : `剧情正文：\n${scene}\n\n${focus?"剧情焦点："+focus+"\n":""}画面人物：${options.subject}`;
 const raw=await sendLLMRequest(config,preset,[
   {role:"system",content:`${task}不要解释、标题或代码块。${output}`},
   {role:"user",content:input+(structured?"\n需单独翻译的外貌："+JSON.stringify(fields):"")},
 ],[],undefined,{skipOutputRegex:true,skipWorldline:true,appId:app==="story"?"story":"chat-offline-image",debugSessionId:sessionId});
 const clean=raw.trim().replace(/^```[^\n]*\n?|```$/g,"").trim();
 const appearance={character,user};
 let prompt=clean;
 if(structured){
   let data;
   try { data=JSON.parse(clean); } catch { throw Error("未能分开识别画面和外貌提示词，请重试。"); }
   for(const key of onlyTraits?Object.keys(fields):["prompt",...Object.keys(fields)]){
     if(typeof data?.[key]!=="string"||!data[key].trim())throw Error("画面或人物外貌翻译不完整，请重试。");
     checkEnglish(data[key]);
   }
   prompt=onlyTraits?scene:data.prompt.trim();
   if(translateCharacter)appearance.character=data.character.trim();
   if(translateUser)appearance.user=data.user.trim();
 }
 if(!prompt||/^SKIP\b/i.test(prompt))throw Error("没有可用的提示词，请重试。");
 if(options.language!=="zh")checkEnglish(prompt);
 return {prompt:manual?prompt:prompt.slice(0,1800),appearance};
}
