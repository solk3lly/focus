begin;

-- 1. Relax user_client_state.timer_preset CHECK constraint to allow user-created custom preset identifiers.
do $$
declare
  cname text;
begin
  for cname in
    select conname
    from pg_constraint
    where conrelid = 'public.user_client_state'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%timer_preset%'
  loop
    execute format('alter table public.user_client_state drop constraint %I', cname);
  end loop;
end $$;

alter table public.user_client_state
  add constraint user_client_state_timer_preset_check
  check (timer_preset ~ '^[a-zA-Z0-9_-]{1,100}$');

-- 2. Update workspace_base:
--    a) Honor ui_preferences->'streakRestDays' (weekday numbers 0=Sun..6=Sat) in streak calculation.
--    b) Return the full 7-day week (respecting p_request->>'weekStart') for screen = 'calendar' so Week View shows all sessions and tasks.
create or replace function public.workspace_base(p_request jsonb)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  screen text := p_request->>'view';
  d date := (p_request->>'day')::date;
  lo date;
  hi date;
  day_lo date;
  day_hi date;
  week_start integer := case when (p_request->>'weekStart') in ('0', '1', '6') then (p_request->>'weekStart')::int else 1 end;
  week_delta integer;
  rest_days integer[] := '{}';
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
    if screen = 'calendar' then
      week_delta := ((extract(dow from d)::int - week_start) + 7) % 7;
      day_lo := d - week_delta;
      day_hi := day_lo + 6;
    else
      day_lo := d;
      day_hi := d;
    end if;

    tables := tables || jsonb_build_object(
      'tasks', (select jsonb_agg(to_jsonb(t) - 'user_id' - 'created_at' order by id)
        from public.tasks t where user_id = uid and date between day_lo::text and day_hi::text),
      'ddays', (select jsonb_agg(to_jsonb(t) - 'user_id' - 'created_at' order by id) from public.ddays t where user_id = uid),
      'study_days', (select jsonb_agg(to_jsonb(t) - 'user_id')
        from public.study_days t where user_id = uid and date between day_lo::text and day_hi::text),
      'breaks', (select jsonb_agg(to_jsonb(b) - 'user_id' - 'created_at' order by id) from public.breaks b
        where b.user_id = uid and id in (select item from public.focus_parts where user_id = uid and day between day_lo and day_hi and source = 'break')),
      'study_sessions', (
        with ids as (
          select item as id from public.focus_parts where user_id = uid and day between day_lo and day_hi and source <> 'break'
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
      select coalesce(array_agg(distinct val::int), '{}') into rest_days
        from public.user_client_state ucs,
             lateral jsonb_array_elements_text(
               case when jsonb_typeof(ucs.ui_preferences->'streakRestDays') = 'array'
                    then ucs.ui_preferences->'streakRestDays'
                    else '[]'::jsonb end
             ) as elem(val)
        where ucs.user_id = uid
          and val ~ '^[0-6]$';
      if coalesce(array_length(rest_days, 1), 0) >= 7 then
        rest_days := '{}';
      end if;

      cursor_day := d;
      <<chunks>>
      loop
        for daily in
          select cursor_day - i as dt,
                 coalesce(f.study, 0) as seconds,
                 o.date is not null as off_day,
                 sf.date is not null as frozen_day,
                 (extract(dow from (cursor_day - i))::int = any(rest_days)) as rest_day
            from generate_series(0, chunk_size - 1) i
            left join public.focus_days(uid, cursor_day - chunk_size + 1, cursor_day) f on f.day = cursor_day - i
            left join public.day_offs o on o.user_id = uid and o.date = (cursor_day - i)::text
            left join public.streak_freezes sf on sf.user_id = uid and sf.date = cursor_day - i
            order by i
        loop
          if daily.seconds >= coalesce(settings.streak_min_minutes, 60) * 60 then streak := streak + 1;
          elsif daily.dt <> d and not daily.off_day and not daily.frozen_day and not daily.rest_day then exit chunks;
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
      from public.day_offs where user_id = uid and date between least(lo, day_lo)::text and greatest(hi, day_hi)::text));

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

commit;
