-- Run once in a maintenance window. Any invalid or overlapping timed history aborts
-- the transaction, including the backfill. Resolve the original rows and retry.
begin;
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
set local search_path = pg_catalog, public, extensions;

create function public.focus_ranges(parts jsonb, cap bigint)
returns int8multirange language plpgsql immutable set search_path = '' as $$
declare
  pair jsonb;
  a bigint;
  b bigint;
  last_end bigint := 0;
  total bigint := 0;
  spans int8range[] := '{}';
begin
  if jsonb_typeof(parts) is distinct from 'array' or jsonb_array_length(parts) not between 1 and 500 then
    raise exception 'Expected 1 to 500 time segments' using errcode='22023';
  end if;
  for pair in select value from jsonb_array_elements(parts) loop
    if jsonb_typeof(pair) <> 'array' or jsonb_array_length(pair) <> 2
       or jsonb_typeof(pair->0) <> 'number' or jsonb_typeof(pair->1) <> 'number' then
      raise exception 'Invalid time segment' using errcode='22023';
    end if;
    a := (pair->>0)::bigint;
    b := (pair->>1)::bigint;
    if a < last_end or b <= a or b > 8640000000000000 then
      raise exception 'Invalid time range or order' using errcode='22023';
    end if;
    total := total + b - a;
    last_end := b;
    spans := array_append(spans,int8range(a,b,'[)'));
  end loop;
  if total not between 1000 and cap then
    raise exception 'Duration outside allowed limits' using errcode='22023';
  end if;
  return int8multirange(variadic spans);
end $$;

alter table public.study_sessions add constraint focus_no_overlap exclude using gist
  (user_id with =, (public.focus_ranges(segments,case kind when 'timer' then 43200000 else 86400000 end)) with &&)
  where (kind <> 'legacy');
alter table public.breaks add constraint focus_break_limit
  check (public.focus_ranges(segments,10800000) is not null);

create function public.focus_check_end() returns trigger language plpgsql set search_path='' as $$
begin
  if new.kind <> 'legacy' and (new.segments->-1->>1)::bigint > extract(epoch from now())*1000+60000 then
    raise exception 'Session ends in the future' using errcode='22023';
  end if;
  return new;
end $$;
create trigger focus_check_end before insert or update of segments,kind on public.study_sessions
  for each row execute function public.focus_check_end();
create trigger focus_check_end before insert or update of segments on public.breaks
  for each row execute function public.focus_check_end();

create index focus_latest on public.study_sessions(user_id, ((segments->-1->>1)::bigint) desc, id desc) where kind <> 'legacy';
create index focus_legacy on public.study_sessions(user_id,date desc) where kind='legacy';
create index focus_history on public.practice_attempts(user_id,date desc nulls last,id);
create index focus_result_subjects on public.practice_attempts using gin(results jsonb_path_ops);

create table public.focus_revisions(
  user_id uuid primary key references auth.users on delete cascade,
  revision bigint not null
);
create table public.focus_parts(
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  source text not null,
  item text not null,
  subject_id text,
  subject_name text,
  seconds double precision not null,
  primary key(user_id,source,item,day)
);
create index focus_daily on public.focus_parts(user_id,day);
alter table public.focus_revisions enable row level security;
alter table public.focus_parts enable row level security;
create policy focus_owner on public.focus_revisions for select to authenticated using ((select auth.uid())=user_id);
create policy focus_owner on public.focus_parts for select to authenticated using ((select auth.uid())=user_id);
revoke all on public.focus_revisions,public.focus_parts from public,anon,authenticated;
grant select on public.focus_revisions,public.focus_parts to authenticated;

-- Local dates first, then each local 05:00 converted separately to an instant.
create function public.focus_split(parts jsonb, zone text)
returns table(day date, seconds double precision) language plpgsql stable rows 2 set search_path='' as $$
begin
  return query with pieces as (
    select (value->>0)::bigint a,(value->>1)::bigint b from jsonb_array_elements(parts)
  ), dates as (
    select a,b,(timezone(zone,to_timestamp(a/1000.0))-interval '5 hours')::date d0,
      (timezone(zone,to_timestamp((b-1)/1000.0))-interval '5 hours')::date d1 from pieces
  ), bounds as (
    select a,b,d0+i d,
      extract(epoch from timezone(zone,(d0+i)+time '05:00'))*1000 lo,
      extract(epoch from timezone(zone,(d0+i+1)+time '05:00'))*1000 hi
    from dates cross join lateral generate_series(0,d1-d0) i
  )
  select d,(sum(greatest(0,least(b,hi)-greatest(a,lo)))/1000)::double precision
  from bounds group by d;
end;
$$;

-- The two maintenance functions are not API endpoints. Only triggers and the migration
-- owner may write derived rows. They always use the owner from the source record.
create function public.focus_rebuild(uid uuid, zone text) returns void
language plpgsql set search_path='' as $$
begin
  delete from public.focus_parts where user_id=uid;
  insert into public.focus_parts
  select uid,p.day,'study',s.id,s.subject_id,s.subject_name,p.seconds
    from public.study_sessions s cross join lateral public.focus_split(s.segments,zone) p
    where s.user_id=uid and s.kind<>'legacy'
  union all
  select uid,s.date::date,'legacy',s.id,s.subject_id,s.subject_name,s.duration_seconds
    from public.study_sessions s where s.user_id=uid and s.kind='legacy' and s.duration_seconds>0
  union all
  select uid,p.day,'break',b.id,null,null,p.seconds
    from public.breaks b cross join lateral public.focus_split(b.segments,zone) p where b.user_id=uid;
end $$;
revoke all on function public.focus_rebuild(uuid,text) from public,anon,authenticated;

create function public.focus_changed() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  uid uuid := coalesce(new.user_id,old.user_id);
  zone text;
begin
  if tg_op='UPDATE' and new.user_id<>old.user_id then
    raise exception 'Owner changes are unsupported';
  end if;
  if tg_op='DELETE' and not exists(select 1 from auth.users where id=uid) then return null; end if;
  insert into public.focus_revisions values(uid,1)
    on conflict(user_id) do update set revision=public.focus_revisions.revision+1;
  if tg_table_name not in ('study_sessions','breaks','user_settings') then return null; end if;
  zone := coalesce((select time_zone from public.user_settings where user_id=uid),'Asia/Singapore');
  if tg_table_name='user_settings' then
    if coalesce(old.time_zone,'Asia/Singapore')<>zone then perform public.focus_rebuild(uid,zone); end if;
    return null;
  end if;
  if tg_op<>'INSERT' then
    delete from public.focus_parts where user_id=uid and item=old.id
      and source=case when tg_table_name='breaks' then 'break' when old.kind='legacy' then 'legacy' else 'study' end;
  end if;
  if tg_op='DELETE' then return null; end if;
  if tg_table_name='breaks' then
    insert into public.focus_parts select uid,day,'break',new.id,null,null,seconds from public.focus_split(new.segments,zone);
  elsif new.kind='legacy' then
    if new.duration_seconds>0 then
      insert into public.focus_parts values(uid,new.date::date,'legacy',new.id,new.subject_id,new.subject_name,new.duration_seconds);
    end if;
  else
    insert into public.focus_parts select uid,day,'study',new.id,new.subject_id,new.subject_name,seconds
      from public.focus_split(new.segments,zone);
  end if;
  return null;
end $$;
revoke all on function public.focus_changed() from public,anon,authenticated;

do $$
declare tbl text; uid uuid;
begin
  foreach tbl in array array['subjects','study_sessions','breaks','tasks','ddays','day_offs','syllabus_nodes',
    'focus_arcs','practice_attempts','practice_volumes','study_days','user_settings'] loop
    execute format('create trigger focus_revision after insert or update or delete on public.%I
      for each row execute function public.focus_changed()',tbl);
  end loop;
  for uid in select user_id from public.study_sessions union select user_id from public.breaks loop
    perform public.focus_rebuild(uid,coalesce((select time_zone from public.user_settings where user_id=uid),'Asia/Singapore'));
  end loop;
end $$;

-- Daily values are shared by Timer, Calendar, Stats and arc summaries. Keep the
-- imported daily precedence decision at read time so a study_days edit is immediate.
create table public.focus_daily_totals(
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  timed float8 not null,
  legacy float8 not null,
  rest float8 not null,
  primary key(user_id,day)
);
alter table public.focus_daily_totals enable row level security;
create policy focus_owner on public.focus_daily_totals for select to authenticated using ((select auth.uid())=user_id);
revoke all on public.focus_daily_totals from public,anon,authenticated;
grant select on public.focus_daily_totals to authenticated;
insert into public.focus_daily_totals
select user_id,day,coalesce(sum(seconds) filter(where source='study'),0),
  coalesce(sum(seconds) filter(where source='legacy'),0),coalesce(sum(seconds) filter(where source='break'),0)
  from public.focus_parts group by user_id,day;

-- Source edits delete old contributions and insert new ones under the per-owner
-- revision lock. Recompute only affected days, avoiding cumulative rounding drift.
create function public.focus_total_changed() returns trigger
language plpgsql set search_path='' as $$
declare
  uid uuid := coalesce(new.user_id,old.user_id);
  d date := coalesce(new.day,old.day);
begin
  if tg_op='DELETE' and not exists(select 1 from auth.users where id=uid) then return null; end if;
  insert into public.focus_daily_totals
  select uid,d,coalesce(sum(seconds) filter(where source='study'),0),
    coalesce(sum(seconds) filter(where source='legacy'),0),coalesce(sum(seconds) filter(where source='break'),0)
    from public.focus_parts where user_id=uid and day=d having count(*)>0
  on conflict(user_id,day) do update set timed=excluded.timed,legacy=excluded.legacy,rest=excluded.rest;
  if not found then delete from public.focus_daily_totals where user_id=uid and day=d; end if;
  return null;
end $$;
revoke all on function public.focus_total_changed() from public,anon,authenticated;
create trigger focus_total_change after insert or delete on public.focus_parts
  for each row execute function public.focus_total_changed();

create function public.focus_save_interval(p_row jsonb,p_edit boolean,p_break boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare
  uid uuid := auth.uid();
  key text := p_row->>'id';
  subj text := p_row->>'subject_id';
  style text := p_row->>'kind';
  parts jsonb := nullif(p_row->'segments','null');
begin
  if uid is null or key is null or length(trim(key)) not between 1 and 120 then
    raise exception 'Invalid owner or ID' using errcode='22023';
  end if;
  if p_break then
    insert into public.breaks(user_id,id,kind,segments) values(uid,key,style,parts)
      on conflict(user_id,id) do nothing;
    if not found and not exists(select 1 from public.breaks where user_id=uid and id=key and kind=style and segments=parts) then
      raise exception 'Break ID is already in use' using errcode='23505';
    end if;
    return;
  end if;
  perform 1 from public.subjects where user_id=uid and id=subj for key share;
  if not found then raise exception 'Select an existing subject' using errcode='22023'; end if;
  if p_edit then
    update public.study_sessions set subject_id=subj,subject_name=p_row->>'subject_name',kind=style,
      date=p_row->>'date',start_time=p_row->>'start_time',duration_seconds=(p_row->>'duration_seconds')::float8,
      segments=parts where user_id=uid and id=key;
    if not found then raise exception 'Session no longer exists' using errcode='PT409'; end if;
  else
    if style not in ('manual','timer') then raise exception 'Invalid session type' using errcode='22023'; end if;
    insert into public.study_sessions(user_id,id,subject_id,kind,segments) values(uid,key,subj,style,parts)
      on conflict(user_id,id) do nothing;
    if not found and not exists(select 1 from public.study_sessions where user_id=uid and id=key
      and subject_id=subj and kind=style and segments=parts) then
      raise exception 'Session ID is already in use' using errcode='23505';
    end if;
  end if;
end $$;

create function public.focus_delete_subject(p_id text,p_name text)
returns void language plpgsql security invoker set search_path='' as $$
declare uid uuid := auth.uid();
begin
  perform 1 from public.subjects where user_id=uid and id=p_id and name=p_name for update;
  if not found then raise exception 'Subject changed. Confirm again.' using errcode='PT409'; end if;
  update public.practice_attempts a set results=(
    select jsonb_agg(case when r->>'subjectId'=p_id and coalesce(r->>'subjectName','')=''
      then r||jsonb_build_object('subjectName',p_name) else r end order by n)
    from jsonb_array_elements(a.results) with ordinality as x(r,n)
  ) where user_id=uid and results @> jsonb_build_array(jsonb_build_object('subjectId',p_id));
  update public.study_sessions set subject_name=p_name where user_id=uid and subject_id=p_id and coalesce(subject_name,'')='';
  update public.tasks set subject_name=p_name where user_id=uid and subject_id=p_id and coalesce(subject_name,'')='';
  update public.syllabus_nodes set subject_name=p_name where user_id=uid and subject_id=p_id and coalesce(subject_name,'')='';
  delete from public.subjects where user_id=uid and id=p_id;
end $$;

create function public.focus_order_subjects(p_ids text[])
returns void language plpgsql security invoker set search_path='' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first' using errcode='42501'; end if;
  perform 1 from public.subjects where user_id=uid order by id for update;
  if (select array_agg(id order by id) from public.subjects where user_id=uid)
      is distinct from (select array_agg(id order by id) from unnest(p_ids) x(id)) then
    raise exception 'Subject list changed. Refresh first.' using errcode='PT409';
  end if;
  update public.subjects s set sort_order=x.n-1 from unnest(p_ids) with ordinality x(id,n)
    where s.user_id=uid and s.id=x.id and s.sort_order<>x.n-1;
end $$;

create function public.focus_save_arc(p_arc jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare uid uuid := auth.uid(); selected boolean := (p_arc->>'active')::boolean;
begin
  if uid is null then raise exception 'Sign in first' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
  if selected then
    update public.focus_arcs set active=false where user_id=uid and active and id<>p_arc->>'id';
  end if;
  insert into public.focus_arcs(user_id,id,name,start_date,end_date,active)
  values(uid,p_arc->>'id',p_arc->>'name',p_arc->>'start_date',p_arc->>'end_date',selected)
  on conflict(user_id,id) do update set name=excluded.name,start_date=excluded.start_date,
    end_date=excluded.end_date,active=excluded.active;
end $$;
revoke execute on function public.focus_order_subjects(text[]),public.focus_save_arc(jsonb) from public,anon;
grant execute on function public.focus_order_subjects(text[]),public.focus_save_arc(jsonb) to authenticated;

create function public.focus_days(uid uuid, lo date, hi date)
returns table(day date, study float8, rest float8) language sql stable security invoker set search_path='' as $$
  with units as (
    select p.day,p.timed,p.legacy,p.rest from public.focus_daily_totals p
      where p.user_id=uid and p.day between lo and hi
  ), legacy as (
    select s.date::date as day,s.duration_seconds from public.study_days s
      where user_id=uid and s.date between lo::text and hi::text
  )
  select coalesce(u.day,l.day),coalesce(u.timed,0)+coalesce(l.duration_seconds,u.legacy,0),coalesce(u.rest,0)
    from units u full join legacy l using(day)
$$;

create function public.focus_workspace(p_request jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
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
  history_page integer := greatest(0,(p_request->>'page')::int);
  total integer;
  selected text := nullif(p_request->>'filter','all');
  month_key text := nullif(p_request->>'month','');
  anchor text := p_request->>'anchor';
  anchor_date text;
  practice jsonb;
begin
  if uid is null then raise exception 'Sign in first' using errcode='42501'; end if;
  select * into settings from public.user_settings where user_id=uid;
  select * into active from public.active_timer where user_id=uid;
  rev := coalesce((select revision::text from public.focus_revisions where user_id=uid),'0');
  envelope := jsonb_build_object('revision',rev,
    'active_timer',case when active.user_id is not null then jsonb_build_array(to_jsonb(active)-'user_id') else '[]'::jsonb end,
    'savedSessionIds',array(select id from public.study_sessions where user_id=uid
      and id in (p_request->>'sessionId',active.draft#>>'{timer,active,id}')),
    'savedBreakIds',array(select id from public.breaks where user_id=uid
      and id in (p_request->>'breakId',active.draft#>>'{timer,rest,id}')));
  if d is null or screen not in ('timer','calendar','progress','stats','arcs','capsule')
     or (settings.user_id is null and coalesce(p_request->>'zone','Asia/Singapore')<>'Asia/Singapore'
         and exists(select 1 from public.focus_parts where user_id=uid)) then
    return envelope||'{"full":true}'::jsonb;
  end if;
  if p_request->>'revision'=rev then return envelope||'{"unchanged":true}'::jsonb; end if;
  tables := jsonb_build_object(
    'user_settings',case when settings.user_id is null then '[]'::jsonb else jsonb_build_array(to_jsonb(settings)-'user_id') end,
    'subjects',(select jsonb_agg(to_jsonb(s)-'user_id'-'created_at' order by sort_order,id) from public.subjects s where user_id=uid),
    'focus_arcs',(select jsonb_agg(to_jsonb(a)-'user_id'-'created_at' order by id) from public.focus_arcs a where user_id=uid));
  meta := jsonb_build_object('view',screen,'day',d);

  if screen in ('timer','calendar') then
    tables := tables || jsonb_build_object(
      'tasks',(select jsonb_agg(to_jsonb(t)-'user_id'-'created_at' order by id) from public.tasks t where user_id=uid and date=d::text),
      'ddays',(select jsonb_agg(to_jsonb(t)-'user_id'-'created_at' order by id) from public.ddays t where user_id=uid),
      'study_days',(select jsonb_agg(to_jsonb(t)-'user_id') from public.study_days t where user_id=uid and date=d::text),
      'breaks',(select jsonb_agg(to_jsonb(b)-'user_id'-'created_at' order by id) from public.breaks b
        where b.user_id=uid and id in (select item from public.focus_parts where user_id=uid and day=d and source='break')),
      'study_sessions',(
        with ids as (
          select item as id from public.focus_parts where user_id=uid and day=d and source<>'break'
          union
          (select id from public.study_sessions where screen='timer' and user_id=uid and kind<>'legacy'
            order by (segments->-1->>1)::bigint desc,id desc limit 1)
          union
          select id from public.study_sessions where screen='timer' and user_id=uid and kind='legacy'
            and date=(select max(date) from public.study_sessions where user_id=uid and kind='legacy')
        )
        select jsonb_agg(to_jsonb(s)-'user_id'-'created_at' order by s.id)
        from ids join public.study_sessions s using(id) where s.user_id=uid));
    if screen='timer' then
      -- Bound the common short streak and avoid a query per day on a multi-year run.
      cursor_day := d;
      <<chunks>>
      loop
        for daily in
          select cursor_day-i as dt,coalesce(f.study,0) as seconds,o.date is not null as off_day
            from generate_series(0,chunk_size-1) i
            left join public.focus_days(uid,cursor_day-chunk_size+1,cursor_day) f on f.day=cursor_day-i
            left join public.day_offs o on o.user_id=uid and o.date=(cursor_day-i)::text
            order by i
        loop
          if daily.seconds>=coalesce(settings.streak_min_minutes,60)*60 then streak:=streak+1;
          elsif daily.dt<>d and not daily.off_day then exit chunks;
          end if;
        end loop;
        cursor_day := cursor_day-chunk_size;
        chunk_size := least(chunk_size*8,4096);
      end loop;
      meta := meta || jsonb_build_object('streak',streak,'mastery',coalesce((
        select jsonb_agg(jsonb_build_array(subject_id,jsonb_build_object('total',n,'mastered',m,'percent',pct)))
        from (select subject_id,count(*) n,count(*) filter(where stage='mastered') m,
          round(100*avg(case stage when 'mastered' then 3 when 'practiced' then 2 when 'learning' then 1 else 0 end)/3) pct
          from public.syllabus_nodes where user_id=uid group by subject_id) x),'[]'::jsonb));
      lo := d; hi := d;
    else
      lo := date_trunc('month',d::timestamp)::date - 6;
      hi := (date_trunc('month',d::timestamp)+interval '1 month')::date + 6;
      meta := meta || jsonb_build_object(
        'durations',(select jsonb_agg(jsonb_build_array(day,study) order by day) from public.focus_days(uid,lo,hi)),
        'taskDates',array(select distinct date from public.tasks where user_id=uid and date between lo::text and hi::text));
    end if;
    tables := tables || jsonb_build_object('day_offs',(select jsonb_agg(jsonb_build_object('date',date))
      from public.day_offs where user_id=uid and date between lo::text and hi::text));

  elsif screen='progress' then
    select start_date::date,greatest(start_date::date,coalesce(end_date::date,d)) into lo,hi
      from public.focus_arcs where user_id=uid and id=nullif(p_request->>'arcId','all');
    if month_key is not null then
      lo := greatest(lo,(month_key||'-01')::date);
      hi := least(hi,((month_key||'-01')::date+interval '1 month')::date-1);
    end if;
    if anchor is not null then
      select date into anchor_date from public.practice_attempts where user_id=uid and id=anchor;
    end if;
    select count(*),case when anchor is null then history_page else
      (count(*) filter(where (date is not null and (anchor_date is null or date>anchor_date))
         or (date is not distinct from anchor_date and id<anchor)) / 50)::int end
    into total,history_page from public.practice_attempts where user_id=uid
      and (lo is null or date between lo::text and hi::text)
      and (selected is null or results @> jsonb_build_array(jsonb_build_object('subjectId',selected)));
    history_page := least(history_page,greatest(0,(total-1)/50));
    select jsonb_agg(to_jsonb(a)-'user_id'-'created_at' order by date desc nulls last,id) into practice from (
      select * from public.practice_attempts where user_id=uid
        and (lo is null or date between lo::text and hi::text)
        and (selected is null or results @> jsonb_build_array(jsonb_build_object('subjectId',selected)))
      order by date desc nulls last,id limit 50 offset history_page*50
    ) a;
    meta := meta || jsonb_build_object('total',total,'page',history_page,'hasPractice',
      exists(select 1 from public.practice_attempts where user_id=uid));
    tables := tables || jsonb_build_object('practice_attempts',practice,
      'syllabus_nodes',(select jsonb_agg(to_jsonb(n)-'user_id'-'created_at' order by id) from public.syllabus_nodes n where user_id=uid),
      'practice_volumes',(select jsonb_agg(to_jsonb(v)-'user_id'-'created_at' order by id) from public.practice_volumes v where user_id=uid));

  elsif screen='arcs' then
    meta := meta || jsonb_build_object(
      'practiceDates',array(select date from public.practice_attempts where user_id=uid and date is not null order by date),
      'durations',(select jsonb_agg(jsonb_build_array(day,study) order by day)
        from public.focus_days(uid,date '0001-01-01',date '9999-12-31')));
  elsif screen='capsule' then
    -- The two tabs need this month and the last week. Hourly charts need original segments.
    select start_date::date,greatest(start_date::date,coalesce(end_date::date,d)) into lo,hi
      from public.focus_arcs where user_id=uid and id=nullif(p_request->>'arcId','all');
    lo := coalesce(lo,least(date_trunc('month',d::timestamp)::date,d-6));
    hi := coalesce(hi,d);
    meta := meta || jsonb_build_object('durations',(select jsonb_agg(jsonb_build_array(day,study) order by day)
        from public.focus_days(uid,date '0001-01-01',date '9999-12-31')));
    tables := tables || jsonb_build_object(
      'study_sessions',(select jsonb_agg(to_jsonb(s)-'user_id'-'created_at' order by id) from public.study_sessions s
        where user_id=uid and id in (select item from public.focus_parts where user_id=uid and day between lo and hi and source<>'break')),
      'study_days',(select jsonb_agg(to_jsonb(s)-'user_id') from public.study_days s
        where user_id=uid and date between lo::text and hi::text),
      'breaks',(select jsonb_agg(to_jsonb(s)-'user_id'-'created_at' order by id) from public.breaks s
        where user_id=uid and id in (select item from public.focus_parts where user_id=uid and day between lo and hi and source='break')),
      'day_offs',(select jsonb_agg(jsonb_build_object('date',date)) from public.day_offs where user_id=uid),
      'syllabus_nodes',(select jsonb_agg(jsonb_build_object('stage',stage)) from public.syllabus_nodes where user_id=uid),
      'practice_attempts',(select jsonb_agg(jsonb_build_object('date',date,'title',title,'results',results) order by id)
        from public.practice_attempts where user_id=uid and date between lo::text and hi::text));
  elsif screen='stats' then
    lo := (p_request->>'start')::date;
    hi := (p_request->>'end')::date;
    if lo is null or hi is null then return envelope||'{"full":true}'::jsonb; end if;
    tables := tables || jsonb_build_object('day_offs',(select jsonb_agg(jsonb_build_object('date',date))
      from public.day_offs where user_id=uid));
    meta := meta || jsonb_build_object('start',lo,'end',hi,
      'practiceCount',(select count(*) from public.practice_attempts where user_id=uid and date between lo::text and hi::text),
      'durations',(select jsonb_agg(jsonb_build_array(day,study,rest) order by day)
         from public.focus_days(uid,date '0001-01-01',date '9999-12-31')),
      'sessionCount',(select count(distinct item collate "C") from public.focus_parts where user_id=uid and day between lo and hi and source<>'break'),
      'sessionSeconds',(select coalesce(sum(seconds),0) from public.focus_parts where user_id=uid and day between lo and hi and source<>'break'),
      'totals',(select jsonb_agg(jsonb_build_array(subject_id,seconds,subject_name) order by first_day,first_id)
        from (select subject_id,sum(seconds) seconds,min(subject_name) subject_name,min(day) first_day,min(item) first_id from (
          select subject_id,seconds,subject_name,day,item from public.focus_parts p
          where user_id=uid and day between lo and hi and (source='study' or (source='legacy' and
            not exists(select 1 from public.study_days l where l.user_id=uid and l.date=p.day::text)))
          union all
          select v->>'subjectId',(v->>'durationSeconds')::float8,null,date::date,'' from public.study_days
            cross join lateral jsonb_array_elements(subjects) v where user_id=uid and date between lo::text and hi::text
        ) x group by subject_id) y));
  end if;
  return envelope||jsonb_build_object('tables',tables,'viewMeta',meta);
end $$;

revoke execute on function public.focus_workspace(jsonb),public.focus_days(uuid,date,date),
 public.focus_save_interval(jsonb,boolean,boolean),public.focus_delete_subject(text,text),
 public.focus_ranges(jsonb,bigint),public.focus_split(jsonb,text) from public,anon;
grant execute on function public.focus_workspace(jsonb),public.focus_days(uuid,date,date),
 public.focus_save_interval(jsonb,boolean,boolean),public.focus_delete_subject(text,text),
 public.focus_ranges(jsonb,bigint) to authenticated;
commit;
