begin;

-- 1. Default day_start_hour when omitted or null (legacy writers and pre-day_start_hour backups).
create or replace function public.default_user_settings_day_start_hour()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.day_start_hour is null then
    new.day_start_hour := 5;
  end if;
  return new;
end;
$$;
revoke all on function public.default_user_settings_day_start_hour() from public, anon, authenticated;
drop trigger if exists user_settings_default_day_start_hour on public.user_settings;
create trigger user_settings_default_day_start_hour
  before insert or update on public.user_settings
  for each row execute function public.default_user_settings_day_start_hour();

create or replace function public.restore_study_backup(p_id text, p_checksum text) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := public.focus_member_id(); b jsonb; safety jsonb; tab text; lib jsonb; rev bigint;
  prefs jsonb;
begin
  if uid is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  select payload into b from public.client_backups where user_id = uid and id = p_id::uuid and checksum = p_checksum
    and kind in ('full', 'manual') and checksum = encode(sha256(convert_to(payload::text, 'UTF8')), 'hex');
  if b->>'version' is distinct from '1' or jsonb_typeof(b->'focus') is distinct from 'object'
      or not (b ? 'odd_library_workspaces') then raise exception 'Invalid snapshot'; end if;
  perform 1 from public.active_timer where user_id = uid for update;
  if exists(select from public.active_timer where user_id = uid and draft->>'timer' is not null)
    or exists(select from public.user_client_state where user_id = uid and timer_pending <> '[]') then
    raise exception 'Finish or sync your timer first' using errcode = 'PT409';
  end if;
  safety := public.create_user_backup('full', 'Before study restore');
  lib := b#>'{odd_library_workspaces,data}';
  select revision into rev from public.odd_library_workspaces where user_id = uid;
  if lib is null and rev is not null then
    lib := jsonb_build_object('version', 1, 'ownerId', uid, 'updatedAt', floor(extract(epoch from now()) * 1000)) ||
      '{"subjects":[],"topics":[],"collections":[],"mastery":[],"roadmaps":[],"tryouts":[],"resources":[],"notes":[],"legacy":{"stageRecords":[],"tryoutIds":[]}}';
  end if;
  if lib is not null then perform public.save_odd_library(lib, coalesce(rev, 0), uid); end if;
  foreach tab in array array['study_sessions','breaks','syllabus_nodes','subjects','tasks','ddays','day_offs',
                              'focus_arcs','practice_attempts','practice_volumes','study_days'] loop
    if jsonb_typeof(b->'focus'->tab) is distinct from 'array' then raise exception 'Incomplete snapshot'; end if;
    execute format('delete from public.%I where user_id=$1', tab) using uid;
    execute format('insert into public.%1$I select (jsonb_populate_record(null::public.%1$I,
       jsonb_build_object(''created_at'',now()) || rowdata || jsonb_build_object(''user_id'',$1))).*
       from jsonb_array_elements($2) rowdata', tab) using uid, b->'focus'->tab;
  end loop;
  delete from public.user_settings where user_id = uid;
  if b#>>'{focus,user_settings}' is not null then
    insert into public.user_settings select (jsonb_populate_record(null::public.user_settings,
      jsonb_build_object('day_start_hour', 5) || (b#>'{focus,user_settings}') || jsonb_build_object('user_id', uid))).*;
  end if;
  prefs := b->'user_client_state';
  update public.user_client_state set topic_subject_map = '{}', study_options = '{}', ui_preferences = '{}' where user_id = uid;
  if jsonb_typeof(prefs) = 'object' then
    perform public.save_user_client_state(prefs - 'timer_claims' - 'timer_pending');
  end if;
  return safety;
end $$;
revoke all on function public.restore_study_backup(text, text) from public, anon;
grant execute on function public.restore_study_backup(text, text) to authenticated;

-- 2. Resolve ambiguous fall-back DST day boundaries to the first occurrence, matching JS localDateTimeToUtc.
create or replace function public.focus_split_at(parts jsonb, zone text, start_hour integer)
returns table(day date, seconds double precision) language plpgsql stable rows 2 set search_path = '' as $$
declare safe_hour integer := greatest(0, least(12, coalesce(start_hour, 5)));
begin
  return query with pieces as (
    select (value->>0)::bigint a, (value->>1)::bigint b from jsonb_array_elements(parts)
  ), dates as (
    select a, b,
      (timezone(zone, to_timestamp(a / 1000.0)) - make_interval(hours => safe_hour))::date d0,
      (timezone(zone, to_timestamp((b - 1) / 1000.0)) - make_interval(hours => safe_hour))::date d1
    from pieces
  ), raw_bounds as (
    select a, b, d0 + i d,
      ((d0 + i) + make_time(safe_hour, 0, 0)) lo_wall,
      ((d0 + i + 1) + make_time(safe_hour, 0, 0)) hi_wall,
      timezone(zone, (d0 + i) + make_time(safe_hour, 0, 0)) lo_base,
      timezone(zone, (d0 + i + 1) + make_time(safe_hour, 0, 0)) hi_base
    from dates cross join lateral generate_series(0, d1 - d0) i
  ), bounds as (
    select a, b, d,
      extract(epoch from case
        when timezone(zone, lo_base - interval '1 hour') = lo_wall then lo_base - interval '1 hour'
        when timezone(zone, lo_base - interval '30 minutes') = lo_wall then lo_base - interval '30 minutes'
        else lo_base
      end) * 1000 lo,
      extract(epoch from case
        when timezone(zone, hi_base - interval '1 hour') = hi_wall then hi_base - interval '1 hour'
        when timezone(zone, hi_base - interval '30 minutes') = hi_wall then hi_base - interval '30 minutes'
        else hi_base
      end) * 1000 hi
    from raw_bounds
  )
  select d, (sum(greatest(0, least(b, hi) - greatest(a, lo))) / 1000)::double precision
  from bounds group by d;
end;
$$;
revoke all on function public.focus_split_at(jsonb, text, integer) from public, anon;
grant execute on function public.focus_split_at(jsonb, text, integer) to authenticated;

-- 3. Honor streak_freezes in workspace_base streak calculation.
create or replace function public.workspace_base(p_request jsonb)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  screen text := p_request->>'view';
  d date := (p_request->>'day')::date;
  lo date;
  hi date;
  settings public.user_settings;
  active public.active_timer;
  rev text;
  envelope jsonb;
  tables jsonb;
  meta jsonb;
  cursor_day date;
  chunk_size integer := 28;
  daily record;
  streak integer := 0;
  history_page integer := greatest(0, (p_request->>'page')::int);
  total integer;
  selected text := nullif(p_request->>'filter', 'all');
  month_key text := nullif(p_request->>'month', '');
  anchor text := p_request->>'anchor';
  anchor_date text;
  practice jsonb;
begin
  if uid is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into settings from public.user_settings where user_id = uid;
  select * into active from public.active_timer where user_id = uid;
  rev := coalesce((select revision::text from public.focus_revisions where user_id = uid), '0');
  envelope := jsonb_build_object('revision', rev,
    'active_timer', case when active.user_id is not null then jsonb_build_array(to_jsonb(active) - 'user_id') else '[]'::jsonb end,
    'savedSessionIds', array(select id from public.study_sessions where user_id = uid
      and id in (p_request->>'sessionId', active.draft#>>'{timer,active,id}')),
    'savedBreakIds', array(select id from public.breaks where user_id = uid
      and id in (p_request->>'breakId', active.draft#>>'{timer,rest,id}')));
  if d is null or screen not in ('timer','calendar','progress','stats','arcs','capsule')
     or (settings.user_id is null and coalesce(p_request->>'zone', 'Asia/Singapore') <> 'Asia/Singapore'
         and exists(select 1 from public.focus_parts where user_id = uid)) then
    return envelope || '{"full":true}'::jsonb;
  end if;
  if p_request->>'revision' = rev then return envelope || '{"unchanged":true}'::jsonb; end if;
  tables := jsonb_build_object(
    'user_settings', case when settings.user_id is null then '[]'::jsonb else jsonb_build_array(to_jsonb(settings) - 'user_id') end,
    'subjects', (select jsonb_agg(to_jsonb(s) - 'user_id' - 'created_at' order by sort_order, id) from public.subjects s where user_id = uid),
    'focus_arcs', (select jsonb_agg(to_jsonb(a) - 'user_id' - 'created_at' order by id) from public.focus_arcs a where user_id = uid));
  meta := jsonb_build_object('view', screen, 'day', d);

  if screen in ('timer', 'calendar') then
    tables := tables || jsonb_build_object(
      'tasks', (select jsonb_agg(to_jsonb(t) - 'user_id' - 'created_at' order by id) from public.tasks t where user_id = uid and date = d::text),
      'ddays', (select jsonb_agg(to_jsonb(t) - 'user_id' - 'created_at' order by id) from public.ddays t where user_id = uid),
      'study_days', (select jsonb_agg(to_jsonb(t) - 'user_id') from public.study_days t where user_id = uid and date = d::text),
      'breaks', (select jsonb_agg(to_jsonb(b) - 'user_id' - 'created_at' order by id) from public.breaks b
        where b.user_id = uid and id in (select item from public.focus_parts where user_id = uid and day = d and source = 'break')),
      'study_sessions', (
        with ids as (
          select item as id from public.focus_parts where user_id = uid and day = d and source <> 'break'
          union
          (select id from public.study_sessions where screen = 'timer' and user_id = uid and kind <> 'legacy'
            order by (segments->-1->>1)::bigint desc, id desc limit 1)
          union
          select id from public.study_sessions where screen = 'timer' and user_id = uid and kind = 'legacy'
            and date = (select max(date) from public.study_sessions where user_id = uid and kind = 'legacy')
        )
        select jsonb_agg(to_jsonb(s) - 'user_id' - 'created_at' order by s.id)
        from ids join public.study_sessions s using(id) where s.user_id = uid));
    if screen = 'timer' then
      cursor_day := d;
      <<chunks>>
      loop
        for daily in
          select cursor_day - i as dt,
                 coalesce(f.study, 0) as seconds,
                 o.date is not null as off_day,
                 sf.date is not null as frozen_day
            from generate_series(0, chunk_size - 1) i
            left join public.focus_days(uid, cursor_day - chunk_size + 1, cursor_day) f on f.day = cursor_day - i
            left join public.day_offs o on o.user_id = uid and o.date = (cursor_day - i)::text
            left join public.streak_freezes sf on sf.user_id = uid and sf.date = cursor_day - i
            order by i
        loop
          if daily.seconds >= coalesce(settings.streak_min_minutes, 60) * 60 then streak := streak + 1;
          elsif daily.dt <> d and not daily.off_day and not daily.frozen_day then exit chunks;
          end if;
        end loop;
        cursor_day := cursor_day - chunk_size;
        chunk_size := least(chunk_size * 8, 4096);
      end loop;
      meta := meta || jsonb_build_object('streak', streak, 'mastery', coalesce((
        select jsonb_agg(jsonb_build_array(subject_id, jsonb_build_object('total', n, 'mastered', m, 'percent', pct)))
        from (select subject_id, count(*) n, count(*) filter(where stage = 'mastered') m,
          round(100 * avg(case stage when 'mastered' then 3 when 'practiced' then 2 when 'learning' then 1 else 0 end) / 3) pct
          from public.syllabus_nodes where user_id = uid group by subject_id) x), '[]'::jsonb));
      lo := d; hi := d;
    else
      lo := date_trunc('month', d::timestamp)::date - 6;
      hi := (date_trunc('month', d::timestamp) + interval '1 month')::date + 6;
      meta := meta || jsonb_build_object(
        'durations', (select jsonb_agg(jsonb_build_array(day, study) order by day) from public.focus_days(uid, lo, hi)),
        'taskDates', array(select distinct date from public.tasks where user_id = uid and date between lo::text and hi::text));
    end if;
    tables := tables || jsonb_build_object('day_offs', (select jsonb_agg(jsonb_build_object('date', date))
      from public.day_offs where user_id = uid and date between lo::text and hi::text));

  elsif screen = 'progress' then
    select start_date::date, greatest(start_date::date, coalesce(end_date::date, d)) into lo, hi
      from public.focus_arcs where user_id = uid and id = nullif(p_request->>'arcId', 'all');
    if month_key is not null then
      lo := greatest(lo, (month_key || '-01')::date);
      hi := least(hi, ((month_key || '-01')::date + interval '1 month')::date - 1);
    end if;
    if anchor is not null then
      select date into anchor_date from public.practice_attempts where user_id = uid and id = anchor;
    end if;
    select count(*), case when anchor is null then history_page else
      (count(*) filter(where (date is not null and (anchor_date is null or date > anchor_date))
         or (date is not distinct from anchor_date and id < anchor)) / 50)::int end
    into total, history_page from public.practice_attempts where user_id = uid
      and (lo is null or date between lo::text and hi::text)
      and (selected is null or results @> jsonb_build_array(jsonb_build_object('subjectId', selected)));
    history_page := least(history_page, greatest(0, (total - 1) / 50));
    select jsonb_agg(to_jsonb(a) - 'user_id' - 'created_at' order by date desc nulls last, id) into practice from (
      select * from public.practice_attempts where user_id = uid
        and (lo is null or date between lo::text and hi::text)
        and (selected is null or results @> jsonb_build_array(jsonb_build_object('subjectId', selected)))
      order by date desc nulls last, id limit 50 offset history_page * 50
    ) a;
    meta := meta || jsonb_build_object('total', total, 'page', history_page, 'hasPractice',
      exists(select 1 from public.practice_attempts where user_id = uid));
    tables := tables || jsonb_build_object('practice_attempts', practice,
      'syllabus_nodes', (select jsonb_agg(to_jsonb(n) - 'user_id' - 'created_at' order by id) from public.syllabus_nodes n where user_id = uid),
      'practice_volumes', (select jsonb_agg(to_jsonb(v) - 'user_id' - 'created_at' order by id) from public.practice_volumes v where user_id = uid));

  elsif screen = 'arcs' then
    meta := meta || jsonb_build_object(
      'practiceDates', array(select date from public.practice_attempts where user_id = uid and date is not null order by date),
      'durations', (select jsonb_agg(jsonb_build_array(day, study) order by day)
        from public.focus_days(uid, date '0001-01-01', date '9999-12-31')));
  elsif screen = 'capsule' then
    select start_date::date, greatest(start_date::date, coalesce(end_date::date, d)) into lo, hi
      from public.focus_arcs where user_id = uid and id = nullif(p_request->>'arcId', 'all');
    lo := coalesce(lo, least(date_trunc('month', d::timestamp)::date, d - 6));
    hi := coalesce(hi, d);
    meta := meta || jsonb_build_object('durations', (select jsonb_agg(jsonb_build_array(day, study) order by day)
        from public.focus_days(uid, date '0001-01-01', date '9999-12-31')));
    tables := tables || jsonb_build_object(
      'study_sessions', (select jsonb_agg(to_jsonb(s) - 'user_id' - 'created_at' order by id) from public.study_sessions s
        where user_id = uid and id in (select item from public.focus_parts where user_id = uid and day between lo and hi and source <> 'break')),
      'study_days', (select jsonb_agg(to_jsonb(s) - 'user_id') from public.study_days s
        where user_id = uid and date between lo::text and hi::text),
      'breaks', (select jsonb_agg(to_jsonb(s) - 'user_id' - 'created_at' order by id) from public.breaks s
        where user_id = uid and id in (select item from public.focus_parts where user_id = uid and day between lo and hi and source = 'break')),
      'day_offs', (select jsonb_agg(jsonb_build_object('date', date)) from public.day_offs where user_id = uid),
      'syllabus_nodes', (select jsonb_agg(jsonb_build_object('stage', stage)) from public.syllabus_nodes where user_id = uid),
      'practice_attempts', (select jsonb_agg(jsonb_build_object('date', date, 'title', title, 'results', results) order by id)
        from public.practice_attempts where user_id = uid and date between lo::text and hi::text));
  elsif screen = 'stats' then
    lo := (p_request->>'start')::date;
    hi := (p_request->>'end')::date;
    if lo is null or hi is null then return envelope || '{"full":true}'::jsonb; end if;
    tables := tables || jsonb_build_object('day_offs', (select jsonb_agg(jsonb_build_object('date', date))
      from public.day_offs where user_id = uid));
    meta := meta || jsonb_build_object('start', lo, 'end', hi,
      'practiceCount', (select count(*) from public.practice_attempts where user_id = uid and date between lo::text and hi::text),
      'durations', (select jsonb_agg(jsonb_build_array(day, study, rest) order by day)
         from public.focus_days(uid, date '0001-01-01', date '9999-12-31')),
      'sessionCount', (select count(distinct item collate "C") from public.focus_parts where user_id = uid and day between lo and hi and source <> 'break'),
      'sessionSeconds', (select coalesce(sum(seconds), 0) from public.focus_parts where user_id = uid and day between lo and hi and source <> 'break'),
      'totals', (select jsonb_agg(jsonb_build_array(subject_id, seconds, subject_name) order by first_day, first_id)
        from (select subject_id, sum(seconds) seconds, min(subject_name) subject_name, min(day) first_day, min(item) first_id from (
          select subject_id, seconds, subject_name, day, item from public.focus_parts p
          where user_id = uid and day between lo and hi and (source = 'study' or (source = 'legacy' and
            not exists(select 1 from public.study_days l where l.user_id = uid and l.date = p.day::text)))
          union all
          select v->>'subjectId', (v->>'durationSeconds')::float8, null, date::date, '' from public.study_days
            cross join lateral jsonb_array_elements(subjects) v where user_id = uid and date between lo::text and hi::text
        ) x group by subject_id) y));
  end if;
  return envelope || jsonb_build_object('tables', tables, 'viewMeta', meta);
end $$;

-- 4. Enforce per-user monthly streak freeze quota from ui_preferences.streakFreezePerMonth (default 1, clamped 0..4).
create or replace function public.enforce_streak_freeze_quota()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  raw_limit text;
  quota integer := 1;
  used integer := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('freeze:' || new.user_id::text, 0));
  select ui_preferences->>'streakFreezePerMonth' into raw_limit
    from public.user_client_state where user_id = new.user_id;
  if raw_limit ~ '^[0-9]+$' then
    quota := greatest(0, least(4, raw_limit::integer));
  end if;
  select count(*) into used
    from public.streak_freezes
    where user_id = new.user_id
      and month_key = new.month_key
      and (tg_op = 'INSERT' or date <> old.date);
  if used >= quota then
    raise exception 'Monthly streak freeze quota (%) reached', quota using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_streak_freeze_quota() from public, anon, authenticated;
drop trigger if exists streak_freezes_quota_check on public.streak_freezes;
create trigger streak_freezes_quota_check
  before insert or update on public.streak_freezes
  for each row execute function public.enforce_streak_freeze_quota();

-- 5. Enforce 1,000 reading highlights per user.
create or replace function public.enforce_reading_highlight_cap()
returns trigger language plpgsql security definer set search_path = '' as $$
declare used integer := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('highlight:' || new.user_id::text, 0));
  select count(*) into used from public.reading_highlights where user_id = new.user_id;
  if used >= 1000 then
    raise exception 'Reading highlight limit (1000) reached' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_reading_highlight_cap() from public, anon, authenticated;
drop trigger if exists reading_highlights_cap_check on public.reading_highlights;
create trigger reading_highlights_cap_check
  before insert on public.reading_highlights
  for each row execute function public.enforce_reading_highlight_cap();

commit;
