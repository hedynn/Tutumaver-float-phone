import type {DebugPromptSnapshot} from './debug-store';

/** Viewer grouping only; never changes the API binding or generation context. */
export const DEBUG_REQUEST_APPS = [
 ['chat','聊天'],['moments','朋友圈'],['calendar','日历'],['story','剧情'],
 ['checkphone','查手机'],['reading','阅读'],['dwelling','栖所'],['diary','日记'],['icity','iCity'],
 ['xiaohongshu','小红书'],['shopping','购物'],['interview','在场'],['adventure','冒险'],['map','地图'],
 ['browser','浏览器'],['question_box','提问箱'],['twitter','X'],['theqoo','theqoo'],['weverse','WVS'],['lysn','LYSN'],
 ['ytb','YouTube'],['novel','小说'],['netflix','Netflix'],['phone','电话'],['sms','短信'],
 ['wallet','钱包'],['worldline','世界线'],['game','游戏'],
 ['memory','记忆'],['content_translation','翻译'],['custom_app','自定义 App'],['other','其他'],
] as const;
export type CapturedPromptAppId = typeof DEBUG_REQUEST_APPS[number][0] | 'qa' | 'mascot';
const ids = new Set<string>([...DEBUG_REQUEST_APPS.map(([id])=>id),'qa','mascot']);
export function debugRequestApp(snapshot:Pick<DebugPromptSnapshot,'appId'|'appTags'>):CapturedPromptAppId {
 const id=snapshot.appId;
 if(id==='content_translation')return (snapshot.appTags||[]).map(tag=>debugRequestApp({appId:tag})).find(tag=>tag!=='other'&&tag!=='content_translation')||'content_translation';
 if((snapshot.appTags||[]).includes('icity'))return 'icity';
 if(id==='group_chat')return 'chat';
 if(id==='interview_magazine')return 'interview';
 if(id==='shopping_search')return 'shopping';
 if(/^checkphone/.test(id))return 'checkphone';
 if(/^wallet/.test(id))return 'wallet';
 if(/^custom_app/.test(id))return 'custom_app';
 if(ids.has(id))return id as CapturedPromptAppId;
 // Legacy auxiliary calls used their operation label as appId.
 if(/记忆|提炼|补总结|线下.*总结|embedding/i.test(id))return 'memory';
 if(/Netflix|观影/i.test(id))return 'netflix';
 if(/世界线/.test(id))return 'worldline';
 if(/adventure|冒险/i.test(id))return 'adventure';
 if(/地图|map[:_]/i.test(id))return 'map';
 if(/ytb|YouTube/i.test(id))return 'ytb';
 if(/^(vn|cocreate)$|共创|漫卷|VN.*总结/i.test(id))return 'other';
 return 'other';
}
export function debugRequestMatchesApp(snapshot:Pick<DebugPromptSnapshot,'appId'|'appTags'>,app:CapturedPromptAppId):boolean {
 return app==='content_translation' ? snapshot.appId==='content_translation' : debugRequestApp(snapshot)===app;
}
export function debugRequestTask(snapshot:Pick<DebugPromptSnapshot,'appId'|'appTags'|'operation'>):string {
 return snapshot.operation || snapshot.appTags?.filter(tag=>tag!==snapshot.appId).join(' / ') || snapshot.appId;
}
const taskNames:Record<string,string>={
 generateNovelBooks:'批量新书',generateNovelChapter:'续写章节',generateNovelChapterCommentBatch:'首批章节评论',generateNovelComments:'章节评论与书评',generateNovelPostReplies:'帖子回复',generateNovelPosts:'专区帖子',novelOutline:'小说大纲',rewriteNovelChapter:'重写章节',
 generateVideoDrafts:'视频与短视频草稿',generateYtbFans:'历史贡献者',generateYtbHistory:'频道历史',summarizeYtbSources:'已筛选记录总结',generateNpcProfile:'观众资料',refreshDeals:'商务合作',refreshDms:'私信',refreshNotes:'社区动态',refreshStreams:'直播推荐',

 generateCheckPhoneReading:'阅读',
 generateCheckPhoneWeibo:'微博',
 generateCheckPhoneXiaohongshu:'小红书',
 generateCheckPhoneDouban:'豆瓣',
 generateCheckPhoneMusic:'音乐',
 generateCheckPhoneShopping:'购物',
 generateCheckPhonePhone:'电话',
 generateCheckPhoneAssets:'资产',
 generateCheckPhoneChat:'聊天记录',
 generateCheckPhonePhotos:'相册',
 generateCheckPhoneBrowser:'浏览器',
 generateCheckPhoneMessages:'短信',
 generateCheckPhoneBilibili:'哔哩哔哩',
 generateCheckPhoneYoutube:'YouTube',
 generateCheckPhoneX:'X',
 generateCheckPhoneReddit:'Reddit',
 generateCheckPhoneSteam:'Steam',
 generateCheckPhoneTelegram:'Telegram',
 generateCheckPhoneTakeout:'外卖',
 generateCheckPhoneEmail:'邮件',
 generateCheckPhoneNotes:'备忘录',
 generateCheckPhoneInstagram:'Instagram',
 generateCheckPhoneDouyin:'抖音',
 generateCalendarScheduleRange:'批量日程',generateDiaryEntryForCharacter:'角色日记',translateDiaryEntry:'日记翻译',
 generateDwellingLayout:'房间布局',generateItemHtml:'物品详情',callGameLLM:'游戏互动',
 generateCharacterInterviewAnswer:'嘉宾回答',generateWorldSkeleton:'生成世界',characterReact:'同行角色反应',companionDeclare:'同行角色宣言',generateAdventureSummary:'冒险总结',
 summonNetflix:'观影对话',translateNovelTo:'小说翻译',generateShoppingCatalog:'商品批量生成',generateShoppingSearchResults:'商品搜索',
 generateStoryCompletion:'剧情续写',generateTheqooPosts:'帖子与首批评论',generateTheqooMoreComments:'更多评论',generateTheqooCommentFollowups:'评论后续',
 generateWeverseArtistPost:'成员发帖',generateWeverseCommunities:'批量社区动态',generateWeverseOfficialPost:'官方发帖',generateWeverseOfficialNotice:'官方公告',generateWeverseFanBatch:'粉丝动态',generateWeverseArtistReply:'成员评论回复',generateWeverseScheduleBatch:'公开日程',
 generateXiaohongshuNpcFeed:'路人推荐流',generateXiaohongshuCharacterActivity:'角色动态',generateXiaohongshuNpcDmReply:'路人私信',translateVideoTexts:'视频翻译',
 generateCheckPhoneManifest:'手机总览',generateCheckPhoneAppBatch:'批量 App 内容',requestPhonePlay:'查手机互动',

 host:'主持开场与提问',audience:'现场观众互动',article:'采访成稿',answer:'角色回答',text:'文字聊天',offline:'线下聊天',voice:'通话',video:'视频通话',followup:'追发',entries:'角色日记',translation:'翻译',
 post:'发帖',comment:'评论',comments:'评论区',reply:'回复',dm:'私信',world:'世界动态',fan:'粉丝动态',live:'直播',
 'official-notice':'官方公告',schedule:'日程',reaction:'互动',activity:'活动',mention:'提及',npc_feed:'路人动态',
 npc_user_post:'路人主页',npc_comment_reply:'路人评论回复',npc_more_comments:'更多评论',npc_dm_reply:'路人私信',
 generateWeverseLiveOpening:'直播开场',generateWeverseLiveContinuation:'直播续播',publicLiveComments:'直播观众评论',
 generateWeverseCoLiveRound:'多人直播续播',generateBoxTopic:'提问箱主题',generateBoxRefresh:'提问箱批量问答',
 weverse_live_audience:'直播观众评论',weverse_live:'直播角色发言',diary_world:'iCity 世界日记',
 diary_translation:'日记翻译',question_box_topic:'提问箱主题',question_box_questions:'提问箱问题',
 generateChapterSummary:'章节总结',generateVideoComments:'视频评论',generateShorts:'短视频',
 '记忆向量检索':'记忆向量检索',
};
export function debugTaskLabel(task:string):string {return taskNames[task] || task.split(' / ').map(t=>taskNames[t]||t).join(' · ');}
export function debugAppLabel(app:string):string {return DEBUG_REQUEST_APPS.find(([id])=>id===app)?.[1]||app;}
