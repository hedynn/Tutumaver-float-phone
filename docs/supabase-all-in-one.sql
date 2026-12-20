-- ============================================================================
-- AI 虚拟手机 · Supabase 一键初始化脚本（all-in-one）
-- 在 SQL Editor 整段执行一次即可建齐全部站点云端功能：账号/激活码/会话、
-- 成年审核+审核图片桶（见 docs/verify-setup.md）、便签墙、游戏大厅、
-- 应用市场、内容管理（举报/管理员）、多人联机、现实桥「邮件自动」所需的表。
-- 全部语句幂等，重复执行不报错、不破坏已有数据。
-- 不在本脚本内的：独家特调大厅（docs/mixology-supabase.sql，设计上用独立项目）；
-- 个人云推送（应用内「云服务部署」一键建，不写站点库）。
-- 执行前请确认最后一行是 "-- ===== 全部结束 ====="，缺了说明复制被截断。
-- ============================================================================
-- ==================== docs/account-supabase.sql ====================
-- Account, activation code, and session foundation.
-- Run this in Supabase SQL Editor before enabling account login.

create table if not exists public.app_users (
  id text primary key,
  username text not null unique,
  password_hash text not null,
  display_name text not null,
  status text not null default 'active',
  activated_at timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint app_users_username_check check (username ~ '^[A-Za-z0-9_@.-]{3,40}$'),
  constraint app_users_status_check check (status in ('active', 'disabled'))
);

-- 单机模式（NEXT_PUBLIC_SELF_HOSTED_MODE）下服务端使用固定账号 local_user；
-- 预置本地账号供云端表的外键引用。password_hash 为无法通过校验的占位值，此账号不可登录。
insert into public.app_users (id, username, password_hash, display_name, status)
values ('local_user', 'local_user', 'self_hosted_placeholder', '本地用户', 'active')
on conflict do nothing;

create table if not exists public.activation_codes (
  code text primary key,
  label text,
  status text not null default 'active',
  max_uses integer not null default 1,
  used_count integer not null default 0,
  last_used_by text references public.app_users(id) on delete set null,
  last_used_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint activation_codes_status_check check (status in ('active', 'disabled')),
  constraint activation_codes_max_uses_check check (max_uses >= 1),
  constraint activation_codes_used_count_check check (used_count >= 0)
);

create table if not exists public.app_sessions (
  token_hash text primary key,
  user_id text not null references public.app_users(id) on delete cascade,
  user_agent text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists app_sessions_user_idx
  on public.app_sessions (user_id, expires_at desc);

create index if not exists app_sessions_expires_idx
  on public.app_sessions (expires_at);

alter table public.app_users enable row level security;
alter table public.activation_codes enable row level security;
alter table public.app_sessions enable row level security;

-- These tables are written through Next.js API routes with the service role key.
-- Do not grant anon insert/update permissions here.

-- Atomic registration: claim an activation code and create the account in one
-- transaction. The activation code row is locked (FOR UPDATE) so two concurrent
-- first-time registrations with the same code cannot both succeed past max_uses.
create or replace function public.app_register_account(
  p_id text,
  p_username text,
  p_password_hash text,
  p_display_name text,
  p_code text
)
returns public.app_users
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code public.activation_codes;
  v_user public.app_users;
  v_now timestamptz := now();
begin
  -- Serialize concurrent claims of the same code.
  select * into v_code
  from public.activation_codes
  where code = p_code
  for update;

  if not found then
    raise exception 'activation_code_not_found';
  end if;
  if v_code.status <> 'active' then
    raise exception 'activation_code_disabled';
  end if;
  if v_code.expires_at is not null and v_code.expires_at <= v_now then
    raise exception 'activation_code_expired';
  end if;
  if v_code.used_count >= v_code.max_uses then
    raise exception 'activation_code_exhausted';
  end if;

  if exists (select 1 from public.app_users where username = p_username) then
    raise exception 'username_taken';
  end if;

  insert into public.app_users
    (id, username, password_hash, display_name, status, activated_at, last_login_at, created_at, updated_at)
  values
    (p_id, p_username, p_password_hash, coalesce(nullif(p_display_name, ''), p_username),
     'active', v_now, v_now, v_now, v_now)
  returning * into v_user;

  update public.activation_codes
  set used_count = used_count + 1,
      last_used_by = p_id,
      last_used_at = v_now,
      updated_at = v_now
  where code = p_code;

  return v_user;
end;
$$;

-- Example activation code. Change this before public release.
-- insert into public.activation_codes (code, label, max_uses)
-- values ('CHANGE_ME', 'internal test', 20)
-- on conflict (code) do update
-- set label = excluded.label,
--     max_uses = excluded.max_uses,
--     status = 'active',
--     updated_at = now();
-- ==================== docs/verify-supabase.sql ====================
-- 成年审核 · 激活码自助申请
-- 在 Supabase SQL Editor 中执行一次。
-- 依赖：docs/account-supabase.sql（activation_codes 表）已执行。

create table if not exists public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  query_code text not null unique,
  contact text not null,
  image_path text,
  status text not null default 'pending',
  activation_code text,
  note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint verification_requests_status_check check (status in ('pending', 'approved', 'rejected'))
);

-- 开启 RLS 且不创建任何 policy：仅 service_role（服务端 API）可读写。
alter table public.verification_requests enable row level security;

create index if not exists verification_requests_status_idx
  on public.verification_requests (status, created_at desc);

-- 私有图片桶（public=false：匿名/客户端不可读，只有服务端能取）
insert into storage.buckets (id, name, public)
values ('verification-images', 'verification-images', false)
on conflict (id) do nothing;
-- ==================== docs/notewall-supabase.sql ====================
-- Supabase SQL for the global note wall.
-- Run this once in the Supabase SQL editor.

create table if not exists public.note_wall_boards (
  id text primary key,
  title text not null default '便签墙',
  width integer not null default 1600,
  height integer not null default 1200,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.note_wall_notes (
  id uuid primary key default gen_random_uuid(),
  board_id text not null references public.note_wall_boards(id) on delete cascade,

  author_type text not null check (author_type in ('user', 'character')),
  author_id text not null,
  author_name text not null,
  is_anonymous boolean not null default false,

  summary text not null,
  body text not null,

  x integer not null,
  y integer not null,
  width integer not null,
  height integer not null,
  size text not null default 'medium' check (size in ('small', 'medium', 'large')),

  paper text not null default 'plain',
  tape text not null default 'none',
  font text not null default 'default',
  decoration text not null default 'none',

  raw_css text,
  safe_style jsonb not null default '{}'::jsonb,

  created_by text,
  updated_by text,
  deleted_by text,
  deleted_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.note_wall_notes
  add column if not exists is_anonymous boolean not null default false;

create index if not exists note_wall_notes_board_created_idx
  on public.note_wall_notes (board_id, created_at);

create table if not exists public.note_wall_comments (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references public.note_wall_notes(id) on delete cascade,

  author_id text not null,
  author_name text not null,
  body text not null,
  is_anonymous boolean not null default false,

  created_by text,
  deleted_by text,
  deleted_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.note_wall_comments
  add column if not exists is_anonymous boolean not null default false;

create index if not exists note_wall_comments_note_created_idx
  on public.note_wall_comments (note_id, created_at);

insert into public.note_wall_boards (id, title, width, height)
values ('global', '便签墙', 1600, 1200)
on conflict (id) do nothing;

alter table public.note_wall_boards enable row level security;
alter table public.note_wall_notes enable row level security;
alter table public.note_wall_comments enable row level security;

grant select on public.note_wall_boards to anon;
grant select on public.note_wall_notes to anon;
grant select on public.note_wall_comments to anon;

drop policy if exists "note_wall_boards_public_read" on public.note_wall_boards;
create policy "note_wall_boards_public_read"
  on public.note_wall_boards
  for select
  to anon
  using (true);

drop policy if exists "note_wall_notes_public_read" on public.note_wall_notes;
create policy "note_wall_notes_public_read"
  on public.note_wall_notes
  for select
  to anon
  using (deleted_at is null);

drop policy if exists "note_wall_comments_public_read" on public.note_wall_comments;
create policy "note_wall_comments_public_read"
  on public.note_wall_comments
  for select
  to anon
  using (deleted_at is null);

alter table public.note_wall_boards replica identity full;
alter table public.note_wall_notes replica identity full;
alter table public.note_wall_comments replica identity full;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'note_wall_boards'
  ) then
    alter publication supabase_realtime add table public.note_wall_boards;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'note_wall_notes'
  ) then
    alter publication supabase_realtime add table public.note_wall_notes;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'note_wall_comments'
  ) then
    alter publication supabase_realtime add table public.note_wall_comments;
  end if;
end $$;
-- ==================== docs/game-hall-supabase.sql ====================
-- Supabase SQL for the game hall marketplace.
-- Run this once in the Supabase SQL editor.

create table if not exists public.game_hall_games (
  id text primary key,

  title text not null,
  code_name text not null,
  subtitle text not null default '',
  synopsis text not null default '',
  play_note text not null default '',
  cover_image text not null default '',
  tags jsonb not null default '[]'::jsonb,

  author_id text not null default 'anonymous',
  author_name text not null default '匿名作者',
  author_avatar text not null default '',
  source text not null default 'community' check (source in ('builtin', 'community', 'local')),
  version integer not null default 1,

  role_slots jsonb not null default '[]'::jsonb,
  picker_html text not null,
  game_html text not null,
  allow_external_control boolean not null default false,

  purchase_count integer not null default 0 check (purchase_count >= 0),
  rating numeric not null default 0 check (rating >= 0 and rating <= 5),
  like_count integer not null default 0 check (like_count >= 0),
  favorite_count integer not null default 0 check (favorite_count >= 0),
  comment_count integer not null default 0 check (comment_count >= 0),

  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.game_hall_games
  add column if not exists role_slots jsonb not null default '[]'::jsonb;

alter table public.game_hall_games
  add column if not exists picker_html text not null default '';

alter table public.game_hall_games
  add column if not exists game_html text not null default '';

alter table public.game_hall_games
  add column if not exists allow_external_control boolean not null default false;

alter table public.game_hall_games
  add column if not exists play_note text not null default '';

alter table public.game_hall_games
  add column if not exists cover_image text not null default '';

alter table public.game_hall_games
  add column if not exists author_avatar text not null default '';

alter table public.game_hall_games
  add column if not exists like_count integer not null default 0 check (like_count >= 0);

alter table public.game_hall_games
  add column if not exists favorite_count integer not null default 0 check (favorite_count >= 0);

alter table public.game_hall_games
  add column if not exists comment_count integer not null default 0 check (comment_count >= 0);

create index if not exists game_hall_games_updated_idx
  on public.game_hall_games (updated_at desc)
  where deleted_at is null;

create index if not exists game_hall_games_author_idx
  on public.game_hall_games (author_id, updated_at desc)
  where deleted_at is null;

create index if not exists game_hall_games_tags_idx
  on public.game_hall_games using gin (tags);

create table if not exists public.game_hall_likes (
  game_id text not null references public.game_hall_games(id) on delete cascade,
  user_id text not null,
  created_at timestamptz not null default now(),
  primary key (game_id, user_id)
);

create index if not exists game_hall_likes_user_idx
  on public.game_hall_likes (user_id, created_at desc);

create table if not exists public.game_hall_favorites (
  game_id text not null references public.game_hall_games(id) on delete cascade,
  user_id text not null,
  created_at timestamptz not null default now(),
  primary key (game_id, user_id)
);

create index if not exists game_hall_favorites_user_idx
  on public.game_hall_favorites (user_id, created_at desc);

create table if not exists public.game_hall_comments (
  id text primary key,
  game_id text not null references public.game_hall_games(id) on delete cascade,
  parent_id text references public.game_hall_comments(id) on delete cascade,
  author_id text not null,
  author_name text not null default '匿名玩家',
  author_avatar text not null default '',
  content text not null,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.game_hall_comments
  add column if not exists parent_id text references public.game_hall_comments(id) on delete cascade;

create index if not exists game_hall_comments_game_idx
  on public.game_hall_comments (game_id, created_at asc)
  where deleted_at is null;

create index if not exists game_hall_comments_parent_idx
  on public.game_hall_comments (game_id, parent_id, created_at asc)
  where deleted_at is null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'game-hall-assets',
  'game-hall-assets',
  true,
  1048576,
  array['image/webp', 'image/png', 'image/jpeg']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.game_hall_games enable row level security;
alter table public.game_hall_likes enable row level security;
alter table public.game_hall_favorites enable row level security;
alter table public.game_hall_comments enable row level security;

-- 收回 anon 直读：game_hall_games 含 game_html/picker_html 整套游戏源码，
-- 开放 anon 会被拿 anon key 绕过服务端 API 匿名批量爬走（likes/favorites 还会泄露用户 ID 关系）。
-- 站内所有游戏大厅读写都走 Next API + service key，无 anon 直连依赖。
revoke select on public.game_hall_games from anon;
revoke select on public.game_hall_likes from anon;
revoke select on public.game_hall_favorites from anon;
revoke select on public.game_hall_comments from anon;

drop policy if exists "game_hall_games_public_read" on public.game_hall_games;
drop policy if exists "game_hall_likes_public_read" on public.game_hall_likes;
drop policy if exists "game_hall_favorites_public_read" on public.game_hall_favorites;
drop policy if exists "game_hall_comments_public_read" on public.game_hall_comments;

alter table public.game_hall_games replica identity full;
alter table public.game_hall_likes replica identity full;
alter table public.game_hall_favorites replica identity full;
alter table public.game_hall_comments replica identity full;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'game_hall_games'
  ) then
    alter publication supabase_realtime add table public.game_hall_games;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'game_hall_comments'
  ) then
    alter publication supabase_realtime add table public.game_hall_comments;
  end if;
end $$;

notify pgrst, 'reload schema';
-- ==================== docs/custom-app-market-supabase.sql ====================
-- Supabase SQL for the custom app marketplace.
-- Run this once in the Supabase SQL editor.

create table if not exists public.custom_app_market_apps (
  id text primary key,
  app_id text not null,
  name text not null,
  version text not null default '1.0.0',
  changelog text not null default '',
  description text not null default '',
  icon_data_url text not null default '',
  permissions jsonb not null default '[]'::jsonb,
  manifest jsonb not null default '{}'::jsonb,

  package_url text not null,
  package_path text not null,
  package_kind text not null default 'floatapp' check (package_kind in ('floatapp', 'zip', 'html')),
  package_size integer not null default 0 check (package_size >= 0),

  author_id text not null,
  author_name text not null default '匿名作者',
  author_avatar text not null default '',

  review_status text not null default 'pending' check (review_status in ('pending', 'approved', 'rejected')),
  install_count integer not null default 0 check (install_count >= 0),
  like_count integer not null default 0 check (like_count >= 0),

  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.custom_app_market_apps
  add column if not exists app_id text not null default '';

alter table public.custom_app_market_apps
  add column if not exists changelog text not null default '';

alter table public.custom_app_market_apps
  add column if not exists icon_data_url text not null default '';

alter table public.custom_app_market_apps
  add column if not exists permissions jsonb not null default '[]'::jsonb;

alter table public.custom_app_market_apps
  add column if not exists manifest jsonb not null default '{}'::jsonb;

alter table public.custom_app_market_apps
  add column if not exists package_url text not null default '';

alter table public.custom_app_market_apps
  add column if not exists package_path text not null default '';

alter table public.custom_app_market_apps
  add column if not exists package_kind text not null default 'floatapp' check (package_kind in ('floatapp', 'zip', 'html'));

alter table public.custom_app_market_apps
  add column if not exists package_size integer not null default 0 check (package_size >= 0);

alter table public.custom_app_market_apps
  add column if not exists review_status text not null default 'pending' check (review_status in ('pending', 'approved', 'rejected'));

alter table public.custom_app_market_apps
  add column if not exists install_count integer not null default 0 check (install_count >= 0);

alter table public.custom_app_market_apps
  add column if not exists like_count integer not null default 0 check (like_count >= 0);

create index if not exists custom_app_market_apps_review_idx
  on public.custom_app_market_apps (review_status, updated_at desc)
  where deleted_at is null;

create index if not exists custom_app_market_apps_author_idx
  on public.custom_app_market_apps (author_id, updated_at desc)
  where deleted_at is null;

create index if not exists custom_app_market_apps_app_id_idx
  on public.custom_app_market_apps (app_id);

create unique index if not exists custom_app_market_apps_app_id_unique_idx
  on public.custom_app_market_apps (app_id)
  where deleted_at is null;

create unique index if not exists custom_app_market_apps_name_unique_idx
  on public.custom_app_market_apps (lower(name))
  where deleted_at is null;

-- 包内容 SHA-256（服务端在发布/更新时计算），用于拒绝「原样重传倒卖」他人应用包
alter table public.custom_app_market_apps
  add column if not exists package_hash text not null default '';

create index if not exists custom_app_market_apps_package_hash_idx
  on public.custom_app_market_apps (package_hash)
  where deleted_at is null and package_hash <> '';

-- 应用包下载留痕：限频依据 + 异常爬取排查（谁、何时、下了哪个包）
create table if not exists public.custom_app_package_downloads (
  id text primary key,
  app_row_id text not null,
  account_id text not null,
  created_at timestamptz not null default now()
);

create index if not exists custom_app_package_downloads_account_idx
  on public.custom_app_package_downloads (account_id, created_at desc);

create index if not exists custom_app_package_downloads_app_idx
  on public.custom_app_package_downloads (app_row_id, created_at desc);

alter table public.custom_app_package_downloads enable row level security;

-- 应用包存储桶：私有。下载一律经服务端 /api/app-market/download 校验后
-- 换发短时签名 URL（登录 + 每小时限频 + 留痕），防匿名批量爬取创作者的包。
-- 存量对象无需搬迁：翻私有只改桶标志位，文件路径原地不动，service key 照常可读。
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'custom-app-market-packages',
  'custom-app-market-packages',
  false,
  5242880,
  array['application/zip', 'application/octet-stream', 'text/html']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.custom_app_market_apps enable row level security;

-- 收回 anon 直读：package_url 直链等列不能绕过服务端 API 被批量拉走。
-- （站内所有市场读写都走 Next API + service key，本无 anon 直连依赖。）
revoke select on public.custom_app_market_apps from anon;

drop policy if exists "custom_app_market_apps_public_read" on public.custom_app_market_apps;

alter table public.custom_app_market_apps replica identity full;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'custom_app_market_apps'
  ) then
    alter publication supabase_realtime add table public.custom_app_market_apps;
  end if;
end $$;

notify pgrst, 'reload schema';
-- ==================== docs/moderation-supabase.sql ====================
-- ═══════════════════════════════════════════════════════════════════
-- 内容管理机制（举报 / 管理员 / 下架 / 封号）· Supabase 一次性初始化
-- 在 Supabase SQL 编辑器整段执行一次即可，重复执行安全（幂等）。
--
-- 执行完后，把你自己的账号提升为管理员（把 your_username 换成用户名）：
--   update public.app_users set role = 'admin' where username = 'your_username';
-- 管理员登录后，在 设置 → 管理中心 处理举报、审核与封号。
-- 没有账号体系时也可用站长密钥（环境变量 APP_MARKET_ADMIN_KEY）兜底。
-- ═══════════════════════════════════════════════════════════════════

-- ── 账号角色：user（默认）/ admin ──
alter table public.app_users
  add column if not exists role text not null default 'user';

-- ── 举报表：应用市场 / 游戏 / 游戏评论 / 联机云文档 / 联机房间 共用 ──
create table if not exists public.content_reports (
  id text primary key,
  content_type text not null check (content_type in ('market_app', 'game', 'game_comment', 'online_doc', 'online_room')),
  content_id text not null,
  content_preview text not null default '',   -- 提交时抓取的内容摘要，供管理员快速判断
  content_owner_id text not null default '',  -- 内容作者（封禁作者用）
  content_owner_name text not null default '',
  reporter_id text not null,
  reporter_name text not null default '',
  reason text not null default '',
  status text not null default 'pending' check (status in ('pending', 'resolved', 'dismissed')),
  resolution text not null default '',        -- 处理结果说明（下架/封禁/驳回…）
  handled_by text,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists content_reports_status_idx
  on public.content_reports (status, created_at desc);
create index if not exists content_reports_reporter_idx
  on public.content_reports (reporter_id, status);
-- 同一人对同一内容只保留一条待处理举报（防刷）
create unique index if not exists content_reports_dedupe_idx
  on public.content_reports (reporter_id, content_type, content_id)
  where status = 'pending';

alter table public.content_reports enable row level security;


-- ==================== docs/online-play-supabase.sql ====================
-- ═══════════════════════════════════════════════════════════════════
-- 联机对战/共享数据（自定义 APP + 游戏大厅）· Supabase 一次性初始化
-- 在 Supabase SQL 编辑器整段执行一次即可，重复执行安全（幂等）。
--
-- 另需两步（联机功能的前提）：
--   1. 站点环境变量新增 SUPABASE_ANON_KEY（Project Settings → API →
--      anon public key）。anon key 本来就是设计为可公开的，浏览器用它
--      直连 Supabase Realtime 传输房间消息；数据表仍只走 service key。
--   2. Supabase Dashboard → Realtime 确认已启用（默认开启）。
-- ═══════════════════════════════════════════════════════════════════

-- ── 实时房间（元数据；消息走 Realtime broadcast，不落库） ──
create table if not exists public.online_rooms (
  id text primary key,
  code text not null,                    -- 4 位房号（玩家输入用）
  channel text not null,                 -- 不可猜测的 Realtime 频道名
  namespace text not null,               -- custom_app:<appId> / game:<gameId>
  host_user_id text not null,
  host_name text not null default '',
  title text not null default '',
  max_players integer not null default 8 check (max_players between 2 and 32),
  meta jsonb not null default '{}'::jsonb,
  banned_user_ids jsonb not null default '[]'::jsonb,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz
);

-- 房号只需在"同命名空间的开放房间"里唯一，关房后可复用
create unique index if not exists online_rooms_open_code_idx
  on public.online_rooms (namespace, code) where status = 'open';
create index if not exists online_rooms_host_idx
  on public.online_rooms (host_user_id, status);
create index if not exists online_rooms_stale_idx
  on public.online_rooms (created_at) where status = 'open';

-- ── 异步共享文档（漂流瓶/排行榜/串门等） ──
create table if not exists public.online_cloud_docs (
  id text primary key,
  namespace text not null,               -- custom_app:<appId> / game:<gameId>
  collection text not null,              -- APP 自定义集合名
  owner_id text not null,
  owner_name text not null default '',
  data jsonb not null default '{}'::jsonb,
  sort_key numeric,                      -- 排行榜等排序用（可空）
  taken_by text,                         -- 漂流瓶：被谁捞走（独占取件）
  taken_at timestamptz,
  report_count integer not null default 0,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists online_cloud_docs_ns_idx
  on public.online_cloud_docs (namespace, collection, created_at desc)
  where deleted_at is null;
create index if not exists online_cloud_docs_owner_idx
  on public.online_cloud_docs (namespace, owner_id)
  where deleted_at is null;
create index if not exists online_cloud_docs_sort_idx
  on public.online_cloud_docs (namespace, collection, sort_key desc)
  where deleted_at is null;

-- ── 权限：两张表只允许 service key 访问（RLS 开启且不加公开策略）──
alter table public.online_rooms enable row level security;
alter table public.online_cloud_docs enable row level security;


-- ==================== docs/push-supabase.sql（现实桥「邮件自动」所需子集） ====================
-- 只取邮件自动用到的部分：快捷指令记录、收件邮箱验证、云端代发频控函数、截图临时桶。
-- 不含旧的站点共享推送（VAPID 密钥表、推送任务、pg_cron 定时扫描），那些新部署不需要——
-- 推送走应用内一键创建的个人云。Next 环境另需 RESEND_API_KEY、REALITY_BRIDGE_EMAIL_FROM，
-- 建议再设 SHORTCUT_EMAIL_VERIFICATION_SECRET；见 README「邮件自动运行」。
create table if not exists public.push_shortcut_commands (
  id text primary key,
  user_id text not null references public.app_users(id) on delete cascade,
  action_id text not null,
  action_name text not null,
  shortcut_name text not null,
  delivery_mode text not null default 'push',
  callback_token text not null,
  action_args jsonb not null default '{}'::jsonb,
  result_mode text not null default 'none',
  status text not null default 'pending',
  result jsonb,
  error text,
  expires_at timestamptz not null,
  notified_at timestamptz,
  claimed_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint push_shortcut_commands_result_mode_check check (result_mode in ('none', 'text', 'image')),
  constraint push_shortcut_commands_delivery_mode_check check (delivery_mode in ('push', 'email')),
  constraint push_shortcut_commands_status_check check (status in ('pending', 'claimed', 'succeeded', 'failed', 'expired', 'cancelled'))
);

-- 旧版总执行器命令不再保留：新增直达快捷指令字段并移除 action_key。
alter table public.push_shortcut_commands add column if not exists shortcut_name text;
alter table public.push_shortcut_commands add column if not exists callback_token text;
alter table public.push_shortcut_commands add column if not exists delivery_mode text not null default 'push';
alter table public.push_shortcut_commands drop column if exists action_key;
delete from public.push_shortcut_commands
 where shortcut_name is null or callback_token is null;
alter table public.push_shortcut_commands alter column shortcut_name set not null;
alter table public.push_shortcut_commands alter column callback_token set not null;
alter table public.push_shortcut_commands drop constraint if exists push_shortcut_commands_delivery_mode_check;
alter table public.push_shortcut_commands add constraint push_shortcut_commands_delivery_mode_check
  check (delivery_mode in ('push', 'email'));

create unique index if not exists push_shortcut_commands_callback_idx
  on public.push_shortcut_commands (callback_token);

create index if not exists push_shortcut_commands_user_idx
  on public.push_shortcut_commands (user_id, created_at desc);

create index if not exists push_shortcut_commands_pending_idx
  on public.push_shortcut_commands (user_id, status, expires_at);

-- 实验性邮件自动执行：收件地址必须先通过验证码确认。
-- Next 环境还需配置 RESEND_API_KEY、REALITY_BRIDGE_EMAIL_FROM，
-- 建议另设 SHORTCUT_EMAIL_VERIFICATION_SECRET。
create table if not exists public.push_shortcut_email_config (
  user_id text primary key references public.app_users(id) on delete cascade,
  recipient text not null,
  verified_at timestamptz,
  verification_hash text,
  verification_expires_at timestamptz,
  verification_sent_at timestamptz,
  verification_attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.push_shortcut_email_config
  add column if not exists verification_attempts integer not null default 0;

-- 云端代发邮件的频控窗口（个人云离线生成触发邮件模式快捷动作时用固定窗口计数）
alter table public.push_shortcut_email_config
  add column if not exists cloud_delivery_count integer not null default 0;
alter table public.push_shortcut_email_config
  add column if not exists cloud_delivery_window_start timestamptz;

-- 云端代发邮件的频控：行锁下读改写，两个并发请求不会都读到同一个旧计数而双双放行。
-- 返回 true 表示本次获得配额。RPC 不存在时 API 路由会退回非原子的读改写实现，
-- 老库不执行本段也不会坏，只是并发下同一窗口可能多放行一两封。
--
-- 窗口与上限写死在函数里，不接受调用方指定：这是 security definer 函数，会绕过
-- RLS，参数越少攻击面越小。下面还会把 PUBLIC 的执行权限收掉，只留 service_role。
-- 早期版本是三参数签名，先删掉，避免两个重载并存。
drop function if exists public.push_shortcut_email_claim_slot(text, integer, integer);

create or replace function public.push_shortcut_email_claim_slot(p_user_id text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window_seconds constant integer := 60;
  v_max constant integer := 6;
  v_row public.push_shortcut_email_config;
  v_within boolean;
  v_count integer;
begin
  select * into v_row from public.push_shortcut_email_config
    where user_id = p_user_id for update;
  if not found then
    return false;
  end if;

  v_within := v_row.cloud_delivery_window_start is not null
    and now() - v_row.cloud_delivery_window_start < make_interval(secs => v_window_seconds);
  v_count := case when v_within then coalesce(v_row.cloud_delivery_count, 0) else 0 end;

  if v_within and v_count >= v_max then
    return false;
  end if;

  update public.push_shortcut_email_config
    set cloud_delivery_count = v_count + 1,
        cloud_delivery_window_start = case when v_within then cloud_delivery_window_start else now() end,
        updated_at = now()
    where user_id = p_user_id;
  return true;
end;
$$;

-- security definer 函数默认对 PUBLIC 可执行，而 PostgREST 会把 public schema 下的
-- 函数暴露成 /rpc/ 端点。不收权限的话，未认证调用方就能以函数所有者身份改别人的
-- 频控行（顶满计数即可让那个账号的云端邮件一直被 429），自部署模式下 user_id 固定
-- 是 local_user，连猜都不用猜。这里只留 service_role。
revoke all on function public.push_shortcut_email_claim_slot(text) from public;
do $$
begin
  execute 'revoke all on function public.push_shortcut_email_claim_slot(text) from anon, authenticated';
exception when undefined_object then
  null; -- 非 Supabase 环境没有这两个角色，忽略
end $$;
do $$
begin
  execute 'grant execute on function public.push_shortcut_email_claim_slot(text) to service_role';
exception when undefined_object then
  null;
end $$;

-- 快捷指令截图临时存储：私有桶，只能经 push-shortcut-result Edge Function
-- 使用每条命令的 callback_token 上传/读取。
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'shortcut-command-media',
  'shortcut-command-media',
  false,
  8388608,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.push_shortcut_commands enable row level security;
alter table public.push_shortcut_email_config enable row level security;


notify pgrst, 'reload schema';
-- ===== 全部结束 =====
