import type { ImageGenerationSettings } from "./settings-types";

export const needsTranslation = (text:string) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text);

export function appearanceText(ref: ImageGenerationSettings["characterReferences"][string] | undefined, nai: boolean) {
  return (nai && ref?.naiFeaturePrompt?.trim()) || ref?.featurePrompt?.trim() || "";
}

/** Subject selection is shared by every provider; identity references cannot add people. */
export function resolveImageSubjects(params:{characterId?:string;includeUserReference?:boolean;omitCharacterReference?:boolean;userReferenceMode?:'solo'|'duo'}){
 const user=!!params.includeUserReference&&!params.omitCharacterReference;
 const duo=user&&params.userReferenceMode==='duo'&&!!params.characterId;
 const character=!!params.characterId&&!params.omitCharacterReference&&(!user||duo);
 const instruction=params.omitCharacterReference?'【画面主体】纯路人或场景。不使用当前角色和User的身份、外貌提示词或参考图。':duo?'【画面主体：双人】仅User与当前角色两人同时入镜。User和角色是不同的人，各自使用对应外貌和参考图，禁止交换脸、混合五官或增加其他人物。':user?'【画面主体：User单人】只画当前User一人。禁止加入当前角色，也不要把角色的外貌或参考图当作User；若画面描述提到合照或其他人，以本单人选项为准。':character?'【画面主体：角色】使用当前角色的外貌与参考图，不自动加入User。':'';
 return {user,character,duo,instruction};
}
