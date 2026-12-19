-- Server-side storage for all client preferences, topic handoffs, and user backups.
-- Replaces browser localStorage, sessionStorage, and IndexedDB completely.
begin;

create table if not exists public.user_client_state (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  appearance text not null default 'auto' check (appearance in ('auto', 'light', 'dark')),
  accent text not null default 'spruce' check (accent in ('spruce', 'cobalt', 'ochre')),
  locale text not null default 'id-ID' check (locale in ('id-ID', 'en-GB', 'en-US', 'es-ES', 'fr-FR', 'ru-RU')),
  shortcuts_enabled boolean not null default true,
  pace_echo boolean not null default true,
  warn_on_close boolean not null default false,
  custom_work integer not null default 45 check (custom_work between 1 and 240),
  custom_rest integer not null default 10 check (custom_rest between 0 and 180),
  timer_preset text not null default 'stopwatch' check (timer_preset in ('stopwatch', 'spark5', 'focus25', 'focus50', 'custom')),
  last_subject_id text check (last_subject_id is null or length(btrim(last_subject_id)) between 1 and 120),
  card_order jsonb not null default '["duration","sessions","days","streak","avgDay","progress"]'::jsonb
    check (jsonb_typeof(card_order) = 'array' and jsonb_array_length(card_order) <= 16),
  reading_preferences jsonb not null default '{}'::jsonb
    check (jsonb_typeof(reading_preferences) = 'object' and octet_length(reading_preferences::text) <= 16384),
  recent_topics jsonb not null default '[]'::jsonb
    check (jsonb_typeof(recent_topics) = 'array' and jsonb_array_length(recent_topics) <= 32),
  topic_subject_map jsonb not null default '{}'::jsonb
    check (jsonb_typeof(topic_subject_map) = 'object' and octet_length(topic_subject_map::text) <= 65536),
  timer_claims jsonb not null default '[]'::jsonb
    check (jsonb_typeof(timer_claims) = 'array' and jsonb_array_length(timer_claims) <= 64),
  timer_pending jsonb not null default '[]'::jsonb
    check (jsonb_typeof(timer_pending) = 'array' and octet_length(timer_pending::text) <= 262144),
  updated_at timestamptz not null default now()
);

alter table public.user_client_state enable row level security;
revoke all on public.user_client_state from public, anon, authenticated;
grant select, insert, update on public.user_client_state to authenticated;
drop policy if exists user_client_state_owner_all on public.user_client_state;
create policy user_client_state_owner_all on public.user_client_state
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
drop policy if exists live_members_only on public.user_client_state;
create policy live_members_only on public.user_client_state as restrictive
  for all to authenticated
  using (user_id = (select public.focus_member_id()))
  with check (user_id = (select public.focus_member_id()));

create table if not exists public.odd_focus_handoffs (
  nonce text primary key check (nonce ~ '^[A-Za-z0-9_-]{16,80}$'),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  topic_id text not null check (length(btrim(topic_id)) between 1 and 180),
  topic_title text not null check (length(btrim(topic_title)) between 1 and 180),
  subject_title text not null check (length(btrim(subject_title)) between 1 and 180),
  subject_id text check (subject_id is null or length(btrim(subject_id)) between 1 and 120),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes'
);
create index if not exists odd_focus_handoffs_user_expiry on public.odd_focus_handoffs(user_id, expires_at);

alter table public.odd_focus_handoffs enable row level security;
revoke all on public.odd_focus_handoffs from public, anon, authenticated;
grant select, insert, delete on public.odd_focus_handoffs to authenticated;
drop policy if exists odd_focus_handoffs_owner_all on public.odd_focus_handoffs;
create policy odd_focus_handoffs_owner_all on public.odd_focus_handoffs
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
drop policy if exists live_members_only on public.odd_focus_handoffs;
create policy live_members_only on public.odd_focus_handoffs as restrictive
  for all to authenticated
  using (user_id = (select public.focus_member_id()))
  with check (user_id = (select public.focus_member_id()));

create table if not exists public.client_backups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('full', 'focus', 'odd_library', 'ruang_legacy', 'preferences', 'manual')),
  label text not null default '' check (length(label) <= 200),
  payload jsonb not null,
  checksum text not null check (checksum ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create index if not exists client_backups_user_created on public.client_backups(user_id, created_at desc);

alter table public.client_backups enable row level security;
revoke all on public.client_backups from public, anon, authenticated;
grant select, insert on public.client_backups to authenticated;
drop policy if exists client_backups_owner_select on public.client_backups;
create policy client_backups_owner_select on public.client_backups
  for select to authenticated
  using (auth.uid() = user_id);
drop policy if exists client_backups_owner_insert on public.client_backups;
create policy client_backups_owner_insert on public.client_backups
  for insert to authenticated
  with check (auth.uid() = user_id);
drop policy if exists live_members_only on public.client_backups;
create policy live_members_only on public.client_backups as restrictive
  for all to authenticated
  using (user_id = (select public.focus_member_id()))
  with check (user_id = (select public.focus_member_id()));

create or replace function public.save_user_client_state(p_patch jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := public.focus_member_id();
  row_out public.user_client_state;
begin
  if uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'Invalid client state patch' using errcode = '22023';
  end if;
  insert into public.user_client_state(user_id) values (uid) on conflict (user_id) do nothing;
  update public.user_client_state set
    appearance = case when p_patch ? 'appearance' then p_patch->>'appearance' else appearance end,
    accent = case when p_patch ? 'accent' then p_patch->>'accent' else accent end,
    locale = case when p_patch ? 'locale' then p_patch->>'locale' else locale end,
    shortcuts_enabled = case when p_patch ? 'shortcuts_enabled' then (p_patch->>'shortcuts_enabled')::boolean else shortcuts_enabled end,
    pace_echo = case when p_patch ? 'pace_echo' then (p_patch->>'pace_echo')::boolean else pace_echo end,
    warn_on_close = case when p_patch ? 'warn_on_close' then (p_patch->>'warn_on_close')::boolean else warn_on_close end,
    custom_work = case when p_patch ? 'custom_work' then (p_patch->>'custom_work')::integer else custom_work end,
    custom_rest = case when p_patch ? 'custom_rest' then (p_patch->>'custom_rest')::integer else custom_rest end,
    timer_preset = case when p_patch ? 'timer_preset' then p_patch->>'timer_preset' else timer_preset end,
    last_subject_id = case when p_patch ? 'last_subject_id' then nullif(btrim(p_patch->>'last_subject_id'), '') else last_subject_id end,
    card_order = case when p_patch ? 'card_order' then p_patch->'card_order' else card_order end,
    reading_preferences = case when p_patch ? 'reading_preferences' then p_patch->'reading_preferences' else reading_preferences end,
    recent_topics = case when p_patch ? 'recent_topics' then p_patch->'recent_topics' else recent_topics end,
    topic_subject_map = case
      when p_patch ? 'topic_subject_map' and jsonb_typeof(p_patch->'topic_subject_map') = 'object'
        then topic_subject_map || (p_patch->'topic_subject_map')
      when p_patch ? 'topic_subject_map'
        then p_patch->'topic_subject_map'
      else topic_subject_map
    end,
    timer_claims = case when p_patch ? 'timer_claims' then p_patch->'timer_claims' else timer_claims end,
    timer_pending = case when p_patch ? 'timer_pending' then p_patch->'timer_pending' else timer_pending end,
    updated_at = now()
  where user_id = uid
  returning * into row_out;
  return to_jsonb(row_out) - 'user_id';
end;
$$;
revoke all on function public.save_user_client_state(jsonb) from public, anon;
grant execute on function public.save_user_client_state(jsonb) to authenticated;

create or replace function public.create_odd_focus_handoff(p_handoff jsonb)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := public.focus_member_id();
  v_nonce text;
  v_topic_id text := btrim(coalesce(p_handoff->>'topicId', ''));
  v_topic_title text := btrim(coalesce(p_handoff->>'topicTitle', ''));
  v_subject_title text := btrim(coalesce(p_handoff->>'subjectTitle', ''));
  v_subject_id text := nullif(btrim(coalesce(p_handoff->>'subjectId', '')), '');
begin
  if uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  if p_handoff is null or jsonb_typeof(p_handoff) <> 'object' then
    raise exception 'Invalid handoff payload' using errcode = '22023';
  end if;
  if length(v_topic_id) not between 1 and 180 or length(v_topic_title) not between 1 and 180 or length(v_subject_title) not between 1 and 180 then
    raise exception 'Topic ID, topic title, and subject title are required' using errcode = '22023';
  end if;
  delete from public.odd_focus_handoffs where user_id = uid and expires_at <= now();
  v_nonce := coalesce(nullif(p_handoff->>'nonce', ''), replace(gen_random_uuid()::text, '-', ''));
  if v_nonce !~ '^[A-Za-z0-9_-]{16,80}$' then
    raise exception 'Invalid handoff nonce' using errcode = '22023';
  end if;
  insert into public.odd_focus_handoffs(nonce, user_id, topic_id, topic_title, subject_title, subject_id)
    values (v_nonce, uid, v_topic_id, v_topic_title, v_subject_title, v_subject_id);
  return v_nonce;
end;
$$;
revoke all on function public.create_odd_focus_handoff(jsonb) from public, anon;
grant execute on function public.create_odd_focus_handoff(jsonb) to authenticated;

create or replace function public.consume_odd_focus_handoff(p_nonce text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := public.focus_member_id();
  row_out public.odd_focus_handoffs;
begin
  if uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  if p_nonce is null or p_nonce !~ '^[A-Za-z0-9_-]{16,80}$' then return null; end if;
  delete from public.odd_focus_handoffs
    where nonce = p_nonce and user_id = uid and expires_at > now()
    returning * into row_out;
  if row_out.nonce is null then return null; end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'topicId', row_out.topic_id,
    'topicTitle', row_out.topic_title,
    'subjectTitle', row_out.subject_title,
    'subjectId', row_out.subject_id
  ));
end;
$$;
revoke all on function public.consume_odd_focus_handoff(text) from public, anon;
grant execute on function public.consume_odd_focus_handoff(text) to authenticated;

create or replace function public.create_user_backup(p_kind text default 'full', p_label text default '')
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := public.focus_member_id();
  v_kind text := coalesce(nullif(btrim(p_kind), ''), 'full');
  v_label text := left(coalesce(btrim(p_label), ''), 200);
  v_payload jsonb := '{}'::jsonb;
  v_checksum text;
  v_out public.client_backups;
begin
  if uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  if v_kind not in ('full', 'focus', 'odd_library', 'ruang_legacy', 'preferences', 'manual') then
    raise exception 'Invalid backup kind' using errcode = '22023';
  end if;
  if v_kind in ('full', 'manual', 'focus') then
    v_payload := v_payload || jsonb_build_object(
      'focus', jsonb_build_object(
        'subjects', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id') from public.subjects t where t.user_id = uid), '[]'::jsonb),
        'study_sessions', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id') from public.study_sessions t where t.user_id = uid), '[]'::jsonb),
        'breaks', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id') from public.breaks t where t.user_id = uid), '[]'::jsonb),
        'tasks', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id') from public.tasks t where t.user_id = uid), '[]'::jsonb),
        'ddays', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id') from public.ddays t where t.user_id = uid), '[]'::jsonb),
        'day_offs', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id') from public.day_offs t where t.user_id = uid), '[]'::jsonb),
        'syllabus_nodes', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id') from public.syllabus_nodes t where t.user_id = uid), '[]'::jsonb),
        'focus_arcs', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id') from public.focus_arcs t where t.user_id = uid), '[]'::jsonb),
        'practice_attempts', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id') from public.practice_attempts t where t.user_id = uid), '[]'::jsonb),
        'practice_volumes', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id') from public.practice_volumes t where t.user_id = uid), '[]'::jsonb),
        'study_days', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id') from public.study_days t where t.user_id = uid), '[]'::jsonb),
        'user_settings', (select to_jsonb(t) - 'user_id' from public.user_settings t where t.user_id = uid),
        'active_timer', (select to_jsonb(t) - 'user_id' from public.active_timer t where t.user_id = uid)
      )
    );
  end if;
  if v_kind in ('full', 'manual', 'odd_library') then
    v_payload := v_payload || jsonb_build_object(
      'odd_library_workspaces', (select to_jsonb(t) - 'user_id' from public.odd_library_workspaces t where t.user_id = uid),
      'reading_positions', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id') from public.reading_positions t where t.user_id = uid), '[]'::jsonb)
    );
  end if;
  if v_kind in ('full', 'manual', 'ruang_legacy') then
    v_payload := v_payload || jsonb_build_object(
      'ruang_workspaces', (select to_jsonb(t) - 'user_id' from public.ruang_workspaces t where t.user_id = uid)
    );
  end if;
  if v_kind in ('full', 'manual', 'preferences') then
    v_payload := v_payload || jsonb_build_object(
      'user_client_state', (select to_jsonb(t) - 'user_id' from public.user_client_state t where t.user_id = uid),
      'user_settings', (select to_jsonb(t) - 'user_id' from public.user_settings t where t.user_id = uid)
    );
  end if;
  v_payload := jsonb_build_object('version', 1, 'kind', v_kind, 'capturedAt', now()) || v_payload;
  v_checksum := encode(sha256(convert_to(v_payload::text, 'UTF8')), 'hex');
  insert into public.client_backups(user_id, kind, label, payload, checksum)
    values (uid, v_kind, v_label, v_payload, v_checksum)
    returning * into v_out;
  return jsonb_build_object(
    'id', v_out.id,
    'kind', v_out.kind,
    'label', v_out.label,
    'checksum', v_out.checksum,
    'created_at', v_out.created_at
  );
end;
$$;
revoke all on function public.create_user_backup(text, text) from public, anon;
grant execute on function public.create_user_backup(text, text) to authenticated;

commit;
