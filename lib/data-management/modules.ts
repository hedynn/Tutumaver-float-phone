import type { DataModuleDefinition, DataModuleId } from "./types";

// Never put the credential used to reach the cloud inside that same cloud
// backup. The run state is device-local bookkeeping and would also make every
// backup change itself. Everything else in AiPhoneKvDB is caught by the
// fallback source below, even when a feature forgot to register its key here.
//
// 本地导出的备份文件是另一回事：它就在用户自己手里，恢复时最需要的恰恰是这份
// 连接信息（项目地址 + 密钥 + 专用项目标记）——没有它，导入备份后云服务显示
// "未部署"，再粘 Access Token 又会走新建项目而连不回原来的桶。所以本地文件
// 单独带上它（见 backup.ts 的 includeCloudCredentials），云端备份照旧不带。
export const CLOUD_CREDENTIAL_KV_KEYS = ["ai_phone_cloud_backup_config_v1"];
const KV_BACKUP_EXCLUDED_KEYS = [
  ...CLOUD_CREDENTIAL_KV_KEYS,
  "ai_phone_cloud_backup_state_v1",
];

// ⚠️ CONTRACT: this list is the single source of truth for BOTH the data
// backup/import/clear system (data-management/backup.ts, idb.ts) AND the
// character "local data library" tool (local-data-fs.ts). Any change to WHERE
// data is stored (a new kv key, a moved key, a new IndexedDB store) MUST be
// mirrored here in the same change — otherwise that data silently disappears
// from backups and from the tool even though it is still physically in storage.
const PRIMARY_DATA_MODULES: DataModuleDefinition[] = [
  {
    id: "chat",
    label: "聊天数据",
    description: "单聊、群聊、线下、短信、电话、答疑助手、聊天插件和待回复状态",
    variant: "action",
    critical: true,
    sources: [
      { type: "indexeddb", dbName: "AiPhoneChatDB", label: "聊天记录" },
      { type: "indexeddb", dbName: "AiPhoneQaDB", label: "答疑助手会话" },
      {
        type: "kv",
        label: "聊天设置与待处理状态",
        keys: [
          "ai_phone_native_phone_v1", "ai_phone_sms_v1",
          "ai_phone_chat_settings_v1",
          "ai_phone_manual_call_groups_v1",
          "ai_phone_chat_character_profiles_v1",
          "ai_phone_followup_schedules_v1",
          "ai_phone_timed_wake_schedules_v1",
          "ai_phone_removed_contacts_v1",
          "ai_phone_chat_status_region_v1",
          "chat-screen-effect-rules",
          "chat-screen-effect-builtins",
          "chat-screen-effects-master-enabled-v1",
          "chat_plugins_v3",
          "time_letters_config_v1",
          "time_letters_data_v1",
          "chat_plugin_vars_v2",
          "chat_plugin_fragments_v2",
          "chat_plugin_errors_v1",
          "ai_phone_offline_music_icon",
          "ai_phone_offline_music_icon_day",
          "ai_phone_image_prompt_language_v1",
          "ai_phone_text_image_mask_v1",
          "rabbit_browser_shares_v1",
          "ai_phone_offline_music_icon_night",
        ],
        prefixes: [
          "chat-generating:",
          "pending_reply_",
          "ai_phone_chat_offline_turns:",
          "ai_phone_chat_offline_scenes:",
          "ai_phone_chat_offline_reply_versions:",
          "ai_phone_offline_image_preference:",
          "ai_phone_offline_image_character:",
          "ai_phone_offline_image_runtime:",
          "ai_phone_chat_offline_story_music:",
          "ai_phone_chat_offline_image_draft:",
          "chat-offline-mode:",
          "chat-theater-mode:",
          "chat_plugin_data_v1:",
        ],
      },
      {
        type: "localStorage",
        label: "聊天迁移标记",
        keys: ["ai_phone_idb_migrated_v1"],
      },
    ],
  },
  {
    id: "voice_favorites",
    label: "语音收藏",
    description: "Chat 通话单句与语音消息的独立音频收藏；电话原收藏仍随电话数据备份",
    variant: "teal",
    critical: true,
    large: true,
    sources: [{ type: "indexeddb", dbName: "AiPhoneVoiceFavoritesDB", label: "收藏音频与文字索引" }],
  },
  {
    id: "settings",
    label: "设置与规则",
    description: "API、语音、绑定、预设、世界书、正则和工具配置",
    variant: "teal",
    critical: true,
    sources: [
      { type: "indexeddb", dbName: "AiPhoneSettingsDB", label: "设置数据库" },
      {
        type: "kv",
        label: "设置与规则键值",
        keys: [
          "ai_phone_api_configs_v1",
          "ai_phone_voice_configs_v1",
          "ai_phone_image_generation_settings_v1",
          "ai_phone_bindings_v1",
          "ai_phone_schedule_prompts_v1",
          "ai_phone_content_prompts_v1",
          "ai_phone_content_languages_v1",
          "ai_phone_content_language_catalog_v1",
          "ai_phone_media_preferences_v1",
          "ai_phone_media_scopes_v1",
          "ai_phone_text_images_v1",
          "ai_phone_theqoo_prompt_v1",
          "ai_phone_follow_up_config_v1",
          "ai_phone_chat_send_config_v1",
          "ai_phone_user_identities_v1",
          "ai_phone_char_settings_v1",
          "ai_phone_rest_tools_v1",
          "ai_phone_rest_tool_packages_v1",
          "ai_phone_composite_tools_v1",
          "ai_phone_composite_tool_packages_v1",
          "ai_phone_mcp_servers_v1",
          "ai_phone_internal_capabilities_v1",
          "weixin_bots_v1",
          "weixin_keepalive_v1",
          "weixin_cloud_sync_config_v1",
          "ai_phone_agent_computer_cfg_v1",
          "ai_phone_idle_reconnect_rules_v1",
          "ai_phone_character_routines_v1",
          "ai_phone_sleep_cycles_v1",
          "ai_phone_call_first_speaker_v1",
          "ai_phone_lock_v1",
          "ai_phone_builtin_apple_font_v1",
          "ai_phone_before_builtin_apple_theme_v1",
          "ai_phone_qa_feedback_v1",
          "ai_phone_qa_github_v1",
          "ai_phone_media_maintenance_config_v1",
        ],
        prefixes:["ai_phone_model_list:"],
      },
      {
        type: "localStorage",
        label: "设置迁移标记",
        keys: ["ai_phone_settings_idb_migrated_v1"],
      },
    ],
  },
  {
    id: "characters",
    label: "角色卡与素材",
    description: "角色卡、角色版本、世界线、关系布局、身份和背景素材",
    variant: "success",
    critical: true,
    sources: [
      {
        type: "kv",
        label: "角色卡与角色素材",
        keys: [
          "ai_phone_characters_v1",
          "ai_phone_character_worlds_v1", "ai_phone_worldline_v1", "ai_phone_character_world_layout_v1",
          "ai_phone_bg_items_v1",
          "ai_phone_character_versions_v1",
          "ai_phone_relationship_suggestions_v1",
        ],
      },
    ],
  },
  {
    id: "desktop",
    label: "桌面与主题",
    description: "桌面布局、小组件、主题、图标、自定义 CSS 和社交展示资料",
    variant: "success",
    critical: true,
    sources: [
      { type: "indexeddb", dbName: "AiPhoneMascotDB", label: "桌宠聊天" },
      { type: "indexeddb", dbName: "ai_phone_theme_db_v1", label: "主题素材库" },
      {
        type: "kv",
        label: "桌面与主题配置",
        keys: [
          "ai_phone_icon_layout_v1",
          "ai_phone_icon_layout_v2",
          "ai_phone_desktop_folders_v1",
          "ai_phone_dock_layout_v1",
          "ai_phone_canvas_pan_v2",
          "ai_phone_widgets_v1",
          "ai_phone_diy_templates_v1",
          "ai_phone_theme_profile_v1", "ai_phone_theme_presets_v1", "ai_phone_received_stickers_v1",
          "css-schemes-v1",
          "chat-app-custom-css",
          "chat-profile-background-v1",
          "music-custom-css",
          "calendar-custom-css",
          "moments_cover_asset_v1",
          "moments_cover_asset_id",
          "moments_signature",
          "ai_phone_sticker_packs_v1",
          "ai_phone_sticker_assign_v1",
          "ai_phone_mascot_settings_v1",
          "ai_phone_css_assets_v1",
          "music-custom-bg-v1",
        ],
      },
    ],
  },
  {
    id: "memory",
    label: "记忆",
    description: "长期记忆、核心记忆、事件计数与摘要时间戳",
    variant: "warning",
    critical: true,
    sources: [
      { type: "indexeddb", dbName: "ai_phone_memory_db_v1", label: "记忆数据库" },
      {
        type: "kv",
        label: "记忆配置与计数",
        keys: ["ai_phone_memory_config_v1"],
        prefixes: [
          "ai_phone_mem_evt_count_",
          "ai_phone_mem_last_sum_",
          "ai_phone_mem_core_count_",
          "ai_phone_mem_last_core_sum_",
          "note_wall_events_",
          "ai_phone_interview_magazine_events_",
          "ai_phone_cocreate_events_",
        ],
      },
      {
        type: "localStorage",
        label: "便签墙本地设置",
        keys: [
          "ai_phone_note_wall_timer_settings_v1",
          "ai_phone_note_wall_local_user_v1",
        ],
      },
    ],
  },
  {
    id: "social",
    label: "社交内容",
    description: "朋友圈、小红书、X、Weverse、LYSN、TheQoo、提问箱、YouTube 和好友申请",
    variant: "action",
    sources: [
      { type: "localStorage", label: "TheQoo", keys: ["ai_phone_theqoo_state_v1"] },
      // Moments posts & comments live in their own DB (per-record rows).
      { type: "indexeddb", dbName: "AiPhoneMomentsDB", label: "朋友圈记录" },
      {
        type: "kv",
        label: "社交状态与小红书",
        keys: [
          "ai_phone_moments_ai_schedule_v1",
          "ai_phone_moments_pending_reactions_v1",
          "ai_phone_moments_config_v1",
          "ai_phone_moments_last_seen_v1",
          "ai_phone_xiaohongshu_state_v1", "ai_phone_twitter_v1",
          "ai_phone_question_box_v1", "ai_phone_question_box_v2",
          "ai_phone_ytb_v1", "ai_phone_ytb_videos_v1",
          "ai_phone_friend_requests_v1",
          "ai_phone_contact_recommendations_v1",
          "ai_phone_shared_communications_v1",
          "ai_phone_weverse_state_v1",
          "ai_phone_lysn_v1",
        ],
        prefixes: ["wvs_live_check_v1_", "checkphone:xiaohongshu:readThreads", "xiaohongshu_events_", "ai_phone_xiaohongshu_events_"],
      },
    ],
  },
  {
    id: "apps",
    label: "内容应用",
    description: "钱包、购物、日历、日记、iCity、相册、经期、Netflix、自定义应用及阅读音乐偏好",
    variant: "teal",
    large: true,
    sources: [
      {
        type: "kv",
        label: "内容应用配置与缓存",
        keys: [
          "ai_phone_calendar_plans_v1",
          "ai_phone_calendar_pending_v1",
          "ai_phone_calendar_public_clues_v1",
          "ai_phone_calendar_master_v1",
          "ai_phone_calendar_master_v2",
          "ai_phone_calendar_config_v1",
          "ai_phone_diary_entries_v1", "ai_phone_netflix_v1",
          "ai_phone_icity_v1",
          "rabbit_icity_access_v1",
          "ai_phone_diary_entry_timer_settings_v1",
          "ai_phone_diary_entry_font_asset_v1",
          "ai_phone_diary_entry_font_scale_v1",
          "ai_phone_shopping_state_v1",
          "ai_phone_wallet_state_v1",
          "ai_phone_wallet_legacy_owner_v1",
          "ai_phone_wallet_custom_currencies_v1",
          "ai_phone_photo_library_v1",
          "ai_phone_reading_interaction_config_v1",
          "ai_phone_reading_appearance_v1",
          "ai_phone_menstrual_config_v1",
          "ai_phone_menstrual_records_v1",
          "ai_phone_menstrual_period_care_triggers_v1",
          "ai_phone_music_api_v1",
          "ai_phone_netease_cookie_v1",
          "ai_phone_music_queue_v1",
          "ai_phone_track_playlist_map_v1",
          "music_api_config_v1",
          "netease_cookie_v1",
          "music_queue_v1",
          "music_track_playlist_map_v1",
          "music-user-recent",
          "reading-import-diagnostic-v1",
          "reading_import_diag_v1",
          "ai_phone_music_sync_v1",
          "ai_phone_custom_apps_v1",
          "ai_phone_custom_app_icon_styles_v1",
          "ai_phone_custom_app_notifications_v1",
          "ai_phone_custom_app_badges_v1",
          "ai_phone_custom_app_tasks_v1",
          "ai_phone_custom_app_world_activations_v1",
          "ai_phone_custom_app_suggestions_v1",
        ],
        prefixes: [
          "ai_phone_character_wallet_v1_",
          "ai_phone_user_wallet_v1_",
          "ai_phone_custom_app_data_v1:",
          "ai_phone_custom_app_timeline_v1:",
        ],
      },
    ],
  },
  {
    id: "resource_hub",
    label: "资源集市",
    description: "摊主钥匙（自己发布资源的所有权凭证）、昵称头像与集市设置",
    variant: "teal",
    sources: [
      {
        type: "kv",
        label: "摊主身份与集市设置",
        keys: [
          // 钥匙丢了就再也管不了自己发过的资源，必须跟着备份走
          "ai_phone_resource_hub_identity_v1",
          "ai_phone_resource_hub_my_uploads_v1",
          "ai_phone_resource_hub_profile_v1",
          "ai_phone_resource_hub_upload_cfg_v1",
          "ai_phone_resource_hub_source_v1",
          "ai_phone_resource_hub_flowers_sent_v1",
          "ai_phone_resource_hub_flowers_seen_v1",
          "ai_phone_resource_hub_notice_v2",
        ],
      },
    ],
  },
  {
    id: "creative",
    label: "创作与玩法",
    description: "剧情、查手机快照、地图、住宅、黑市、游戏、小说和采访杂志",
    variant: "success",
    large: true,
    sources: [
      { type: "indexeddb", dbName: "AiPhoneStoryDB", label: "故事" },
      { type: "indexeddb", dbName: "AiPhoneMapDB", label: "地图冒险" },
      { type: "indexeddb", dbName: "AiPhoneDwellingDB", label: "住宅" },
      { type: "indexeddb", dbName: "AiPhoneCheckPhoneDB", label: "查手机快照" },
      {
        type: "kv",
        label: "创作玩法配置",
        keys: [
          // 剧情公用方案仓库（文风/状态栏/小剧场/快捷输入方案），随创作模块备份
          "ai_phone_story_scheme_repo_v1",
          "ai_phone_story_groups_v1",
          "story-active-page-map-v1",
          "map_adventure_interaction_config_v1",
          "map_dm_prompts",
          "map_dm_token_config",
          "map_adventure_summary_config",
          "ai_phone_novelnow_v1", "ai_phone_interview_magazine_programmes_v1", "ai_phone_interview_magazine_hosts_v2",
          "ai_phone_interview_magazine_issues_v1",
          "ai_phone_interview_magazine_drafts_v1",
          "ai_phone_interview_magazine_host_prompt_v1",
          "ai_phone_interview_magazine_memory_prompt_v1",
          "checkphone-settings",
          "rabbit_phone_reconcile_v1", "rabbit_reverse_phone_v1", "rabbit_hidden_chats_v1", "rabbit_phone_access_v1", "rabbit_phone_visits_v1", "rabbit_phone_play_v1",
          "ai_phone_game_state_v1",
          "ai_phone_game_hall_drafts_v1",
          "ai_phone_black_market_state_v1",
          "ai_phone_black_market_user_id_v1",
          "ai_phone_black_market_scene_sessions_v1",
          "ai_phone_black_market_studio_drafts_v1",
        ],
        prefixes: [
          "map_world_theme_", "map_adventure_summary_", "ai_phone_black_market_theater_events_",
          "ai_phone_checkphone_app_selection_", "ai_phone_checkphone_unread_", "ai_phone_checkphone_events_",
        ],
      },
    ],
  },
  {
    id: "media",
    label: "聊天与工具媒体",
    description: "聊天和工具保存的图片、音视频及附件。缺少此项时部分消息的原文件可能无法打开",
    variant: "teal",
    large: true,
    sources: [{ type: "indexeddb", dbName: "AiPhoneMediaCacheDB", label: "聊天与工具媒体缓存" }],
  },
  {
    id: "library",
    label: "书库与本地音乐",
    description: "书架、章节、阅读原文件、阅读外观素材与本地音乐库",
    variant: "teal",
    large: true,
    sources: [
      { type: "indexeddb", dbName: "reading-db", label: "阅读书架与章节" },
      { type: "indexeddb", dbName: "reading-raw-files", label: "阅读原始文件" },
      { type: "indexeddb", dbName: "reading-appearance-assets", label: "阅读外观素材" },
      { type: "indexeddb", dbName: "ai_phone_music_db_v1", label: "本地音乐" },
    ],
  },
  {
    id: "temporary",
    label: "应用缓存",
    description: "音乐搜索、推荐、在线歌单及曲目列表缓存",
    variant: "warning",
    sources: [{
      type: "kv",
      label: "音乐缓存",
      keys: [
          "music-playlists-cache",
          "music-recommend-daily",
          "music-recommend-fm",
          "music-recommend-playlists",
          "music-recommend-hot-search",
          "music-recommend-toplists",
      ],
      prefixes: [
          "music-search-cache:",
          "music-playlist-tracks-",
          "music-playlist-detail-",
      ],
    }],
  },
];

const ownedLocalKeys = PRIMARY_DATA_MODULES.flatMap(module => module.sources.flatMap(source =>
  source.type === "localStorage" ? source.keys ?? [] : []));
const ownedKvKeys = PRIMARY_DATA_MODULES.flatMap((module) => module.sources.flatMap((source) =>
  source.type === "kv" ? (source.keys ?? []) : []));
const ownedKvPrefixes = PRIMARY_DATA_MODULES.flatMap((module) => module.sources.flatMap((source) =>
  source.type === "kv" ? (source.prefixes ?? []) : []));

export const DATA_MODULES: DataModuleDefinition[] = [
  ...PRIMARY_DATA_MODULES,
  {
    id: "cache",
    label: "其他与未分类数据",
    description: "浏览器遗留数据及未归类的应用记录，可能包含存档，建议随完整备份保留",
    variant: "warning",
    large: true,
    sources: [
      {
        type: "kv",
        label: "未分类键值数据",
        includeAll: true,
        excludeKeys: [...ownedKvKeys, ...KV_BACKUP_EXCLUDED_KEYS],
        excludePrefixes: ownedKvPrefixes,
      },
      { type: "localStorage", label: "浏览器遗留缓存", includeAll: true, excludeKeys: ownedLocalKeys },
    ],
  },
];

export function getDataModule(id: DataModuleId): DataModuleDefinition | undefined {
  return DATA_MODULES.find((module) => module.id === id);
}

export function getLightModuleIds(): DataModuleId[] {
  // Size alone cannot tell a large story archive from disposable cache.
  const skipped = new Set<DataModuleId>(["voice_favorites", "media", "library", "temporary", "cache"]);
  return DATA_MODULES.filter(module => !skipped.has(module.id)).map(module => module.id);
}
