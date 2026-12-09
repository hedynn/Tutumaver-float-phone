const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
function loadText(source,stubs={}){const m={exports:{}};const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});assert.equal(out.diagnostics.length,0);new Function('require','module','exports',out.outputText)(id=>{if(id in stubs)return stubs[id];throw Error(id)},m,m.exports);return m.exports;}
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
let native=false,requests=[],status=200,payload=[{model_id:'eleven_v4_turbo',name:'v4 Turbo',can_do_text_to_speech:true}];
const request=kind=>async(url,init)=>{requests.push({kind,url,...init});return new Response(JSON.stringify(payload),{status,headers:{'content-type':'application/json'}})};
global.fetch=request('browser');
const api=loadText(read('lib/elevenlabs-models.ts'),{'./android-tts':{usesAndroidTtsTransport:()=>native,fetchAndroidTts:request('native')}});
// Render the actual JSX picker from settings, rather than a copy of its logic.
const source=read('components/settings/voice-settings.tsx'),ast=ts.createSourceFile('settings.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let selector,voiceSelector,minimaxSelector,languageSelector,input;
function visit(n){
 const text=n.getText(ast);
 if(ts.isJsxElement(n)&&n.openingElement.tagName.getText(ast)==='select'){
  if(text.includes('providerModels.map'))selector=text;
  if(text.includes('options.map(v =>'))voiceSelector=text;
  if(text.includes('DEFAULT_MINIMAX_MODELS.map'))minimaxSelector=text;
  if(text.includes('voice-preview-language-'))languageSelector=text;
 }
 if(ts.isJsxSelfClosingElement(n)&&n.tagName.getText(ast)==='Input'&&text.includes('placeholder="手动输入模型 ID"'))input=text;
 ts.forEachChild(n,visit);
}
visit(ast);
assert(selector&&voiceSelector&&minimaxSelector&&languageSelector&&input);
assert(!source.includes('"手动填写"'));
const defaults=ast.statements.filter(n=>ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>['DEFAULT_ELEVENLABS_MODELS','DEFAULT_FISH_AUDIO_MODELS','DEFAULT_MINIMAX_MODELS','FISH_PREVIEW_TEXT'].includes(d.name.getText(ast)))).map(n=>n.getText(ast)).join('\n');
const jsx=(type,props)=>({type,props});
global.localStorage={setItem:()=>{}};
const ui=loadText(defaults+`
export function render(p){
 const {config,options=[],fishPreviewLanguage='中文',setFishPreviewLanguage,setManualModelIds,setManualVoiceIds,updateConfig}=p;
 const isElevenLabs=config.provider==='ElevenLabs';
 const providerModels=isElevenLabs?DEFAULT_ELEVENLABS_MODELS:DEFAULT_FISH_AUDIO_MODELS;
 const Input='input';
 return {model:(${selector}),voice:(${voiceSelector}),minimaxModel:(${minimaxSelector}),language:(${languageSelector}),input:(${input})};
}`,{'react/jsx-runtime':{jsx,jsxs:jsx}});
const children=node=>[node.props.children].flat(Infinity).filter(Boolean);
for(const provider of ['ElevenLabs','FishAudio','Minimax'])for(const model of ['', 'custom-model', 'eleven_v3', 's2.1-pro-free']){
 const config={id:'test',provider,model,defaultVoice:'stored-voice'};
 let edit,manualVoice=false,manualModel=false,language;
 const view=ui.render({
  config,
  setManualModelIds:fn=>{manualModel=fn({}).test;},
  setManualVoiceIds:fn=>{manualVoice=fn({}).test;},
  setFishPreviewLanguage:value=>{language=value;},
  updateConfig:(id,value)=>{edit={id,...value};},
 });
 const picker=provider==='Minimax'?view.minimaxModel:view.model;
 assert.equal(picker.props.value,model);
 assert.equal(children(picker).some(o=>o.props.value==='__manual__'),provider!=='ElevenLabs');
 if(provider!=='ElevenLabs'){
  picker.props.onChange({target:{value:'__manual__'}});
  assert.equal(manualModel,true);
  assert.equal(edit,undefined);
 }
 assert.equal(view.voice.props.value,'stored-voice');
 view.voice.props.onChange({target:{value:'__manual__'}});
 assert.equal(manualVoice,true);
 view.language.props.onChange({target:{value:'English'}});
 assert.equal(language,'English');
 view.input.props.onChange({target:{value:'custom-other'}});
 assert.deepEqual(edit,{id:'test',model:'custom-other'});
 assert.equal(config.model,model);
}
(async()=>{
 for(native of [false,true])for(const baseUrl of ['', 'https://proxy.example/v1/']){
  const config={baseUrl,apiKey:' test-key '};const result=await api.fetchElevenLabsModels(config);assert.equal(result[0].id,'eleven_v4_turbo');const req=requests.at(-1);
  assert.equal(req.kind,native?'native':'browser');
  assert.equal(req.url,native||baseUrl?(baseUrl?baseUrl.replace(/\/$/,''):'https://api.elevenlabs.io/v1')+'/models':'/api/voice/elevenlabs-models');
  assert.equal(req.method,!native&&!baseUrl?'POST':'GET');
  if(req.method==='GET'){assert.equal(req.body,undefined);assert.equal(req.headers['xi-api-key'],'test-key');}
 }
 status=503;payload={detail:{message:'Service unavailable'}};await assert.rejects(api.fetchElevenLabsModels({apiKey:'x'}),/HTTP 503.*Service unavailable/);
 assert.throws(()=>api.parseElevenLabsModels({}),/格式无效/);
 assert.deepEqual(api.parseElevenLabsModels([{model_id:'voice-conversion',can_do_text_to_speech:false},...Array(2).fill({model_id:'eleven_v3',can_do_text_to_speech:true})]),[{id:'eleven_v3',name:'eleven_v3'}]);
 console.log('PASS APK/web official/custom model routes, errors, TTS filtering, actual JSX manual-entry availability, language selection and preservation of existing settings; no real API calls.');
})().catch(e=>{console.error(e);process.exitCode=1});
