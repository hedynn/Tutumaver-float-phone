import type { DataModuleDefinition, DataModuleId, DataSource } from "./types";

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

// App exports use the same source definitions as full backups. Never infer
// ownership from user data, and never include the catch-all in a single app.
type AppData = { id: string; label: string; module: DataModuleId; sources: DataSource[] };
const appData: AppData[] = [];
export const APP_DATA: readonly AppData[] = appData;
function app(module: DataModuleId, id: string, label: string, sources: DataSource[]) {
  appData.push({ module, id, label, sources });
}

app("chat", "phone", "电话", [
  { type: "kv", keys: ["ai_phone_native_phone_v1"] },
  { type: "localStorage", keys: ["ai_phone_call_stt_warning_hidden_v1"] },
]);
app("chat", "sms", "信息", [
  { type: "kv", keys: ["ai_phone_sms_v1"] },
]);
app("chat", "qa", "答疑助手", [
  { type: "indexeddb", dbName: "AiPhoneQaDB", label: "答疑助手会话" },
]);
app("chat", "chat", "聊天", [
  { type: "indexeddb", dbName: "AiPhoneChatDB", stores: ["messages", "sessions", "contacts"], label: "聊天记录" },
  { type: "kv",
    keys: [
      "ai_phone_chat_settings_v1", "ai_phone_manual_call_groups_v1",
      "ai_phone_chat_character_profiles_v1", "ai_phone_followup_schedules_v1",
      "ai_phone_timed_wake_schedules_v1", "ai_phone_removed_contacts_v1",
      "ai_phone_chat_status_region_v1", "chat-screen-effect-rules",
      "chat-screen-effect-builtins", "chat-screen-effects-master-enabled-v1",
      "chat_plugins_v3", "time_letters_config_v1", "time_letters_data_v1",
      "chat_plugin_vars_v2", "chat_plugin_fragments_v2", "chat_plugin_errors_v1",
      "ai_phone_offline_music_icon", "ai_phone_offline_music_icon_day",
      "ai_phone_offline_music_icon_night", "chat-app-custom-css", "chat-profile-background-v1",
      "ai_phone_chat_call_archives_v1", "ai_phone_offline_summary_chunk_char_limit",
      "ai_phone_offline_summary_direct_char_limit", "ai_phone_session_merge_dismissed_v1",
      "chat-night-mode-v1", "chat_plugin_kakao_seed_v1", "chat_plugins_safe_mode",
      "rabbit_removed_chat_entries_v1",
    ],
    prefixes: [
      "chat-generating:", "pending_reply_", "ai_phone_chat_offline_turns:",
      "ai_phone_chat_offline_scenes:", "ai_phone_chat_offline_reply_versions:",
      "ai_phone_offline_image_preference:", "ai_phone_offline_image_character:",
      "ai_phone_offline_image_runtime:", "ai_phone_chat_offline_story_music:",
      "ai_phone_chat_offline_image_draft:", "chat-offline-mode:", "chat-theater-mode:",
      "chat_plugin_data_v1:", "ai_phone_offline_music_position:", "chat-offline-interaction:",
      "chat_busy_hold_v1_",
    ],
  },
  { type: "localStorage", keys: ["ai_phone_idb_migrated_v1"] },
]);
app("voice_favorites", "voice", "语音收藏", [
  { type: "indexeddb", dbName: "AiPhoneVoiceFavoritesDB", label: "收藏音频与文字索引" },
]);
app("desktop", "mascot", "桌宠", [
  { type: "indexeddb", dbName: "AiPhoneMascotDB", label: "桌宠聊天" },
  { type: "kv", keys: ["ai_phone_mascot_settings_v1"] },
  { type: "localStorage", keys: ["mascot_expanded_packages_v1"] },
]);
app("social", "moments", "朋友圈", [
  { type: "indexeddb", dbName: "AiPhoneMomentsDB", label: "朋友圈记录" },
  { type: "kv",
    keys: [
      "moments_cover_asset_v1", "moments_cover_asset_id", "moments_signature",
      "ai_phone_moments_ai_schedule_v1", "ai_phone_moments_pending_reactions_v1",
      "ai_phone_moments_config_v1", "ai_phone_moments_last_seen_v1",
      "moments_album_hidden_photos_v1", "moments_featured_photos_v1",
      "moments_manual_photos_v1", "moments_profile_music_id", "moments_screen_name",
    ],
  },
]);
app("social", "xhs", "小红书", [
  { type: "kv",
    keys: [
      "ai_phone_xiaohongshu_state_v1",
    ],
    prefixes: [
      "xiaohongshu_events_", "ai_phone_xiaohongshu_events_",
    ],
  },
]);
app("social", "twitter", "X", [
  { type: "kv", keys: ["ai_phone_twitter_v1"] },
]);
app("social", "weverse", "Weverse", [
  { type: "kv",
    keys: [
      "ai_phone_weverse_state_v1",
    ],
    prefixes: [
      "wvs_live_check_v1_", "ai_phone_weverse_events_",
    ],
  },
  { type: "localStorage", keys: ["ii_phone_weverse_follow_state_v1", "ii_phone_weverse_notifications_v1"] },
]);
app("social", "lysn", "LYSN", [
  { type: "kv", keys: ["ai_phone_lysn_v1"] },
]);
app("social", "theqoo", "TheQoo", [
  { type: "localStorage", keys: ["ai_phone_theqoo_state_v1"] },
]);
app("social", "questions", "提问箱", [
  { type: "kv", keys: ["ai_phone_question_box_v1", "ai_phone_question_box_v2"] },
]);
app("social", "youtube", "YouTube", [
  { type: "kv",
    keys: [
      "ai_phone_ytb_v1", "ai_phone_ytb_videos_v1", "ai_phone_ytb_favorites_v1",
      "ai_phone_ytb_short_drafts_v1", "ai_phone_ytb_shorts_v1",
    ],
  },
]);
app("social", "wall", "便签墙", [
  { type: "kv", prefixes: ["note_wall_events_"] },
  { type: "localStorage", keys: ["ai_phone_note_wall_timer_settings_v1", "ai_phone_note_wall_local_user_v1"] },
]);
app("apps", "calendar", "日历", [
  { type: "kv",
    keys: [
      "calendar-custom-css", "ai_phone_calendar_plans_v1", "ai_phone_calendar_pending_v1",
      "ai_phone_calendar_public_clues_v1", "ai_phone_calendar_master_v1",
      "ai_phone_calendar_master_v2", "ai_phone_calendar_config_v1",
    ],
  },
]);
app("apps", "diary", "日记", [
  { type: "kv",
    keys: [
      "ai_phone_diary_entries_v1", "ai_phone_diary_entry_timer_settings_v1",
      "ai_phone_diary_entry_font_asset_v1", "ai_phone_diary_entry_font_scale_v1",
    ],
  },
]);
app("apps", "icity", "iCity", [
  { type: "kv", keys: ["ai_phone_icity_v1", "rabbit_icity_access_v1", "icity-photo-descriptions-v1"] },
]);
app("apps", "shopping", "购物", [
  { type: "kv", keys: ["ai_phone_shopping_state_v1"] },
]);
app("apps", "wallet", "钱包", [
  { type: "kv",
    keys: [
      "ai_phone_wallet_state_v1", "ai_phone_wallet_legacy_owner_v1",
      "ai_phone_wallet_custom_currencies_v1",
    ],
    prefixes: [
      "ai_phone_character_wallet_v1_", "ai_phone_user_wallet_v1_",
    ],
  },
]);
app("apps", "photos", "相册", [
  { type: "kv", keys: ["ai_phone_photo_library_v1"] },
]);
app("apps", "period", "经期", [
  { type: "kv",
    keys: [
      "ai_phone_menstrual_config_v1", "ai_phone_menstrual_records_v1",
      "ai_phone_menstrual_period_care_triggers_v1",
    ],
  },
]);
app("apps", "netflix", "Netflix", [
  { type: "kv", keys: ["ai_phone_netflix_v1"] },
]);
app("apps", "browser", "浏览器收藏", [
  { type: "kv", prefixes: ["rabbit_browser_collection_v1_"] },
]);
app("library", "reading", "阅读", [
  { type: "indexeddb", dbName: "reading-db", label: "阅读书架与章节" },
  { type: "indexeddb", dbName: "reading-raw-files", label: "阅读原始文件" },
  { type: "indexeddb", dbName: "reading-appearance-assets", label: "阅读外观素材" },
  { type: "kv",
    keys: [
      "ai_phone_reading_interaction_config_v1", "ai_phone_reading_appearance_v1",
      "reading-import-diagnostic-v1", "reading_import_diag_v1",
    ],
  },
  { type: "localStorage", keys: ["reading-chat-float-pos-v1"] },
]);
app("library", "music", "音乐", [
  { type: "indexeddb", dbName: "ai_phone_music_db_v1", label: "本地音乐" },
  { type: "kv",
    keys: [
      "music-custom-css", "music-custom-bg-v1",
      "ai_phone_music_queue_v1", "music_queue_v1", "music_track_playlist_map_v1",
      "music-user-recent", "ai_phone_music_sync_v1", "music-playlists-cache",
      "music-recommend-daily", "music-recommend-fm", "music-recommend-playlists",
      "music-recommend-hot-search", "music-recommend-toplists",
      "ai_phone_music_display_profiles_v1", "ai_phone_music_phone_collection_v1",
      "ai_phone_together_listening_v1",
      "music-player-style", "ai_phone_music_source_v1", "ai_phone_track_playlist_map_v1",
    ],
    prefixes: [
      "music-search-cache:", "music-playlist-tracks-", "music-playlist-detail-",
    ],
  },
]);
app("creative", "story", "剧情", [
  { type: "indexeddb", dbName: "AiPhoneStoryDB", label: "故事" },
  { type: "kv",
    keys: [
      "ai_phone_story_scheme_repo_v1", "ai_phone_story_groups_v1", "story-active-page-map-v1",
      "story-last-active-character-id", "story-last-active-target-v1",
    ],
  },
  { type: "localStorage", keys: ["story-phone-position"] },
]);
app("creative", "checkphone", "查手机", [
  { type: "indexeddb", dbName: "AiPhoneCheckPhoneDB", label: "查手机快照" },
  { type: "kv",
    keys: [
      "rabbit_browser_shares_v1", "checkphone-settings", "rabbit_phone_reconcile_v1",
      "rabbit_reverse_phone_v1", "rabbit_hidden_chats_v1", "rabbit_phone_access_v1",
      "rabbit_phone_visits_v1", "rabbit_phone_play_v1", "rabbit_inspection_permissions_v1", "rabbit_inspection_requests_v1",
      "rabbit_reverse_thought_position_v1", "rabbit_secret_inspections_v1",
    ],
    prefixes: [
      "checkphone:xiaohongshu:readThreads", "ai_phone_checkphone_app_selection_",
      "ai_phone_checkphone_unread_", "ai_phone_checkphone_events_",
    ],
  },
]);
app("creative", "map", "地图", [
  { type: "indexeddb", dbName: "AiPhoneMapDB", label: "地图冒险" },
  { type: "kv",
    keys: [
      "map_adventure_interaction_config_v1", "map_dm_prompts", "map_dm_token_config",
      "map_adventure_summary_config",
    ],
    prefixes: [
      "map_world_theme_", "map_adventure_summary_",
    ],
  },
]);
app("creative", "dwelling", "住宅", [
  { type: "indexeddb", dbName: "AiPhoneDwellingDB", label: "住宅" },
  { type: "localStorage", keys: ["dwelling_image_gen_enabled"] },
]);
app("creative", "game", "游戏大厅", [
  { type: "kv", keys: ["ai_phone_game_state_v1", "ai_phone_game_hall_drafts_v1"] },
]);
app("creative", "novel", "小说", [
  { type: "kv", keys: ["ai_phone_novelnow_v1"] },
]);
app("creative", "interview", "采访杂志", [
  { type: "kv",
    keys: [
      "ai_phone_interview_magazine_programmes_v1", "ai_phone_interview_magazine_hosts_v2",
      "ai_phone_interview_magazine_issues_v1", "ai_phone_interview_magazine_drafts_v1",
      "ai_phone_interview_magazine_host_prompt_v1",
      "ai_phone_interview_magazine_memory_prompt_v1",
    ],
    prefixes: [
      "ai_phone_interview_magazine_events_",
    ],
  },
]);

// Keep one bucket per storage kind per module for a single KV scan.
function groupSources(module: DataModuleId, shared: DataSource[]): DataSource[] {
  const sources = [...APP_DATA.filter(item => item.module === module).flatMap(item => item.sources), ...shared];
  const result: DataSource[] = sources.filter(source => source.type === "indexeddb");
  for (const type of ["kv", "localStorage"] as const) {
    const group = sources.filter((source): source is Extract<DataSource, { type: typeof type }> => source.type === type);
    if (!group.length) continue;
    result.push({
      type, label: type === "kv" ? "应用数据与配置" : "本机偏好与迁移标记",
      keys: group.flatMap(source => source.keys ?? []),
      prefixes: group.flatMap(source => source.prefixes ?? []),
    });
  }
  return result;
}

export const PRIMARY_DATA_MODULES: DataModuleDefinition[] = [
  {
    id: "chat",
    label: "聊天数据",
    description: "单聊、群聊、线下、聊天插件、通话归档、电话、信息和答疑助手会话",
    variant: "action",
    critical: true,
    sources: groupSources("chat", [
      { type: "kv",
        keys: [
          "ai_phone_image_prompt_language_v1", "ai_phone_text_image_mask_v1", "ai_phone_text_image_mask_enabled_v1",
        ],
      },
    ]),
  },
  {
    id: "voice_favorites",
    label: "语音收藏",
    description: "Chat 通话单句与语音消息的独立音频收藏；电话原收藏仍随电话数据备份",
    variant: "teal",
    critical: true,
    large: true,
    sources: groupSources("voice_favorites", []),
  },
  {
    id: "settings",
    label: "设置与规则",
    description: "API、语音、绑定、预设、世界书、正则和工具配置",
    variant: "teal",
    critical: true,
    sources: groupSources("settings", [
      { type: "indexeddb", dbName: "AiPhoneSettingsDB", label: "设置数据库" },
      { type: "kv",
        keys: [
          "ai_phone_api_configs_v1", "ai_phone_voice_configs_v1",
          "ai_phone_image_generation_settings_v1", "ai_phone_bindings_v1",
          "ai_phone_schedule_prompts_v1", "ai_phone_content_prompts_v1",
          "ai_phone_content_languages_v1", "ai_phone_content_language_catalog_v1",
          "ai_phone_media_preferences_v1", "ai_phone_media_scopes_v1", "ai_phone_text_images_v1",
          "ai_phone_theqoo_prompt_v1", "ai_phone_follow_up_config_v1",
          "ai_phone_chat_send_config_v1", "ai_phone_user_identities_v1", "ai_phone_identity_seed_v1", "ai_phone_system_style_v1",
          "ai_phone_char_settings_v1", "ai_phone_rest_tools_v1", "ai_phone_rest_tool_packages_v1",
          "ai_phone_composite_tools_v1", "ai_phone_composite_tool_packages_v1",
          "ai_phone_mcp_servers_v1", "ai_phone_internal_capabilities_v1", "weixin_bots_v1",
          "weixin_keepalive_v1", "weixin_cloud_sync_config_v1", "ai_phone_agent_computer_cfg_v1",
          "ai_phone_idle_reconnect_rules_v1", "ai_phone_character_routines_v1",
          "ai_phone_sleep_cycles_v1", "ai_phone_call_first_speaker_v1", "ai_phone_lock_v1",
          "ai_phone_builtin_apple_font_v1", "ai_phone_before_builtin_apple_theme_v1",
          "ai_phone_qa_feedback_v1", "ai_phone_qa_github_v1",
          "ai_phone_media_maintenance_config_v1", "ai_phone_communication_policy_v1",
          "ai_phone_communication_runtime_v1", "ai_phone_content_quantity_ranges",
          "ai_phone_media_decisions_v1", "ai_phone_social_worldbook_binding_migration_v1",
          "push_quiet_hours_v1",
        ],
        prefixes: [
          "ai_phone_model_list:",
        ],
      },
      { type: "localStorage",
        keys: [
          "ai_phone_settings_idb_migrated_v1", "ai_phone_qa_context_budget_chars",
          "ai_phone_qa_max_output_tokens", "ai_phone_qa_max_rounds", "ai_phone_qa_page_chars",
          "ai_phone_qa_stream_idle_ms", "ai_phone_shell_mode_v1", "ai_phone_tts_volume_v1",
          "float_keyboard_auto_send_v1", "ii_phone_fish_preview_language",
        ],
      },
    ]),
  },
  {
    id: "characters",
    label: "角色卡与素材",
    description: "角色卡、角色版本、世界线、关系布局、身份和背景素材",
    variant: "success",
    critical: true,
    sources: groupSources("characters", [
      { type: "kv",
        keys: [
          "ai_phone_characters_v1", "ai_phone_character_worlds_v1", "ai_phone_worldline_v1",
          "ai_phone_character_world_layout_v1", "ai_phone_bg_items_v1",
          "ai_phone_character_versions_v1", "ai_phone_relationship_suggestions_v1",
          "ai_phone_character_app_world_v1",
        ],
      },
    ]),
  },
  {
    id: "desktop",
    label: "桌面与主题",
    description: "桌面布局、小组件、主题、图标、表情包、自定义 CSS 和桌宠",
    variant: "success",
    critical: true,
    sources: groupSources("desktop", [
      { type: "localStorage", keys: ["phone_floating_dock_anchor", "phone_primary_floating_tool"] },
      { type: "indexeddb", dbName: "ai_phone_theme_db_v1", label: "主题素材库" },
      { type: "kv",
        keys: [
          "ai_phone_icon_layout_v1", "ai_phone_icon_layout_v2", "ai_phone_desktop_folders_v1",
          "ai_phone_dock_layout_v1", "ai_phone_canvas_pan_v2", "ai_phone_widgets_v1",
          "ai_phone_diy_templates_v1", "ai_phone_theme_profile_v1", "ai_phone_theme_presets_v1",
          "ai_phone_received_stickers_v1", "css-schemes-v1", "ai_phone_sticker_packs_v1",
          "ai_phone_sticker_assign_v1", "ai_phone_css_assets_v1",
        ],
      },
    ]),
  },
  {
    id: "memory",
    label: "记忆",
    description: "长期记忆、核心记忆、事件计数与摘要时间戳",
    variant: "warning",
    critical: true,
    sources: groupSources("memory", [
      { type: "indexeddb", dbName: "ai_phone_memory_db_v1", label: "记忆数据库" },
      { type: "kv",
        keys: [
          "ai_phone_memory_config_v1", "ai_phone_chat_memory_commits_v1",
          "ai_phone_revoked_memory_sources_v1",
        ],
        prefixes: [
          "ai_phone_mem_evt_count_", "ai_phone_mem_last_sum_", "ai_phone_mem_core_count_",
          "ai_phone_mem_last_core_sum_", "ai_phone_memory_run_v2_",
        ],
      },
    ]),
  },
  {
    id: "social",
    label: "社交内容",
    description: "朋友圈、小红书、X、Weverse、LYSN、TheQoo、提问箱、YouTube、便签墙和好友申请",
    variant: "action",
    sources: groupSources("social", [
      { type: "kv",
        keys: [
          "ai_phone_friend_requests_v1", "ai_phone_contact_recommendations_v1",
          "ai_phone_shared_communications_v1", "ai_phone_social_notifications_v1",
        ],
        prefixes: [
          "pending_friend_reply_",
        ],
      },
    ]),
  },
  {
    id: "apps",
    label: "内容应用",
    description: "钱包、购物、日历、日记、iCity、相册、经期、浏览器收藏、Netflix 及自定义应用",
    variant: "teal",
    large: true,
    sources: groupSources("apps", [
      { type: "kv",
        keys: [
          "ai_phone_custom_apps_v1",
          "ai_phone_custom_app_icon_styles_v1", "ai_phone_custom_app_notifications_v1",
          "ai_phone_custom_app_badges_v1", "ai_phone_custom_app_tasks_v1",
          "ai_phone_custom_app_world_activations_v1", "ai_phone_custom_app_suggestions_v1",
        ],
        prefixes: [
          "ai_phone_custom_app_data_v1:", "ai_phone_custom_app_timeline_v1:",
        ],
      },
    ]),
  },
  {
    id: "resource_hub",
    label: "资源集市",
    description: "摊主钥匙（自己发布资源的所有权凭证）、昵称头像与集市设置",
    variant: "teal",
    sources: groupSources("resource_hub", [
      { type: "kv",
        keys: [
          "ai_phone_resource_hub_identity_v1", "ai_phone_resource_hub_my_uploads_v1",
          "ai_phone_resource_hub_profile_v1", "ai_phone_resource_hub_upload_cfg_v1",
          "ai_phone_resource_hub_source_v1", "ai_phone_resource_hub_flowers_sent_v1",
          "ai_phone_resource_hub_flowers_seen_v1", "ai_phone_resource_hub_notice_v2",
          "ai_phone_resource_hub_key_backup_v1",
        ],
      },
    ]),
  },
  {
    id: "creative",
    label: "创作与玩法",
    description: "剧情、查手机快照、地图、住宅、游戏大厅、小说及采访杂志",
    variant: "success",
    large: true,
    sources: groupSources("creative", []),
  },
  {
    id: "media",
    label: "聊天与工具媒体",
    description: "聊天和工具保存的图片、音视频及附件。缺少此项时部分消息的原文件可能无法打开",
    variant: "teal",
    large: true,
    sources: groupSources("media", [
      { type: "indexeddb", dbName: "AiPhoneMediaCacheDB", label: "聊天与工具媒体缓存" },
    ]),
  },
  {
    id: "library",
    label: "阅读与音乐",
    description: "阅读书架、章节、原文件、外观、音乐库、播放队列、音乐设置及歌单和搜索缓存",
    variant: "teal",
    large: true,
    sources: groupSources("library", [
      // Account credentials stay out of the standalone music export.
      { type: "kv", keys: [
        "ai_phone_music_api_v1", "ai_phone_netease_cookie_v1", "music_api_config_v1", "netease_cookie_v1",
        "ai_phone_qq_music_v1", "ai_phone_openmusic_config_v1",
      ] },
    ]),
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
    label: "兼容存档",
    description: "完整备份自动保留的旧版和暂未登记数据",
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

// Keep the parent module ID for existing importers. Only registered sources
// are serialized, and the manifest shows the actual app during restore.
/** A pre-appId archive identifies a standalone app only if its label is
 * distinct from the registered parent module label. Ambiguous old exports
 * retain the non-destructive record-by-record import path. */
export function getLegacyAppExportCandidates(entry: {id: DataModuleId; label: string}) {
  if (getDataModule(entry.id)?.label === entry.label) return [];
  return APP_DATA.filter(app => app.module === entry.id && app.label === entry.label);
}

export function getAppExport(appId: string): DataModuleDefinition {
  const item = APP_DATA.find(entry => entry.id === appId);
  if (!item) throw new Error("未找到可单独导出的应用");
  const parent = getDataModule(item.module);
  if (!parent) throw new Error("缺少应用所属模块");
  return { ...parent, label: item.label, sources: item.sources };
}

export function getLightModuleIds(): DataModuleId[] {
  // Size alone cannot tell a large story archive from disposable cache.
  const skipped = new Set<DataModuleId>(["voice_favorites", "media", "library", "cache"]);
  return DATA_MODULES.filter(module => !skipped.has(module.id)).map(module => module.id);
}
