import {loadContentPrompt} from "./content-prompt-settings";
import {resolveAuxiliaryApiConfig} from "./settings-storage";
import {simpleLLMCall} from "./api-helpers";
export type LivePlatform="ytb"|"weverse";
export async function summarizeLiveText(platform:LivePlatform,kind:"memory"|"public",text:string,memoryLimit=3000):Promise<string>{
 const api=resolveAuxiliaryApiConfig("memorySummaryApiConfigId");
 if(!api)throw Error("请先配置记忆总结 API");
 if(!text.trim())throw Error("没有可总结的直播内容");
 const template=loadContentPrompt(platform==="ytb"?(kind==="memory"?"ytb.memory":"ytb.public"):(kind==="memory"?"weverse.memory":"weverse.public"));
 const hard=kind==="public"?"仅使用已公开的直播内容；不可推断私人身份、聊天、财务及后台信息。":"只用该角色实际参与或看到的材料，记录他在场期间做了什么、说了什么、回应了哪些问题，以及与用户或连线嘉宾的互动。保留进出场边界，省略普通粉丝网名。";
 const roleReplay=kind==='memory';
 const inputLimit=100000;
 const sectionLimit=roleReplay?Math.max(1,Math.floor((memoryLimit-Math.ceil(text.length/inputLimit)+1)/Math.ceil(text.length/inputLimit))):300;
 const chunks:string[]=[];
 for(let offset=0;offset<text.length;offset+=inputLimit){
  const out=await simpleLLMCall(api,[{role:"user",content:hard+"\n"+template+`\n只输出中文事实摘要，${roleReplay?`本段最多 ${sectionLimit} 字，按实际观看范围保留关键发言、动作、连线和直接互动。`:"约300字。"}保留不确定性，禁止编造数字、身份和事件。\n`+text.slice(offset,offset+inputLimit)}],{appId:platform,operation:kind==="memory"?"直播记忆总结":"直播公开摘要",label:"直播摘要"});
  if(!out.content?.trim()||out.wasTruncated)throw Error("直播摘要生成失败，请重试");chunks.push(out.content.trim());
 }
 const summary=chunks.join("\n");
 return roleReplay?Array.from(summary).slice(0,memoryLimit).join(''):summary;
}

