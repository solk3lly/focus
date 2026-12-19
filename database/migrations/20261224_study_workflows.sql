begin;
alter table public.user_client_state add column study_options jsonb not null default '{}'
  check(jsonb_typeof(study_options)='object' and octet_length(study_options::text)<=131072);
alter table public.tasks add column estimate_minutes integer check(estimate_minutes between 1 and 1440),
  add column topic_id text check(topic_id ~ '^[A-Za-z0-9_-]{1,100}$');
alter table public.study_sessions add column context jsonb
  check(jsonb_typeof(context)='object' and octet_length(context::text)<=4096);
alter function public.save_user_client_state(jsonb) rename to save_client_base;
create function public.save_user_client_state(p_patch jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare saved jsonb; opts jsonb;
begin
  -- A stale tab can acknowledge its own rows only. Keep other pending IDs.
  if p_patch ? 'timer_pending' then
    insert into public.user_client_state(user_id) values(public.focus_member_id()) on conflict do nothing;
    perform 1 from public.user_client_state where user_id=public.focus_member_id() for update;
    select coalesce(jsonb_agg(item),'[]') into opts from (
      select item from public.user_client_state c,jsonb_array_elements(c.timer_pending) item
        where user_id=public.focus_member_id() and not (coalesce(p_patch->'timer_removed','[]') ? (item->>'id'))
          and not exists(select from jsonb_array_elements(p_patch->'timer_pending') n where n->>'id'=item->>'id')
      union all select value from jsonb_array_elements(p_patch->'timer_pending')
    ) q where not exists(select from public.study_sessions s where s.user_id=public.focus_member_id() and s.id=item->>'id' and item->>'action'='session-save' and s.segments=item->'segments' and s.subject_id=item->>'subjectId')
      and not exists(select from public.breaks b where b.user_id=public.focus_member_id() and b.id=item->>'id' and item->>'action'='break-save' and b.segments=item->'segments');
    p_patch:=jsonb_set(p_patch,'{timer_pending}',opts);
  end if;
  saved:=public.save_client_base(p_patch);
  if p_patch ? 'study_options' then
    update public.user_client_state set study_options=study_options || (p_patch->'study_options')
      where user_id=public.focus_member_id() returning study_options into opts;
    saved:=saved||jsonb_build_object('study_options',opts);
  end if;
  return saved;
end $$;

-- Odd Subject is authoritative. Focus keeps a projection for existing reports and a separate unlink value.
create function ruang_private.project_stage() returns trigger
language plpgsql set search_path='' as $$
declare lvl text;
begin
  if new.odd_topic_id is null then
    if tg_op='UPDATE' and old.odd_topic_id is not null then
      new.stage:=coalesce(old.legacy_stage,old.stage);
    end if;
    new.legacy_stage:=null;
  else
    new.legacy_stage:=case when tg_op='UPDATE' then coalesce(old.legacy_stage,old.stage)
                           else coalesce(new.legacy_stage,new.stage) end;
    select m->>'level' into lvl from public.odd_library_workspaces w,
      jsonb_array_elements(w.data->'mastery') m
      where w.user_id=new.user_id and m->>'topicId'=new.odd_topic_id;
    new.stage:=case lvl when 'mastered' then 'mastered' when 'learning' then 'learning'
      when 'practicing' then 'practiced' when 'reviewing' then 'practiced' else 'untouched' end;
  end if;
  return new;
end $$;
create trigger project_stage before insert or update on public.syllabus_nodes
  for each row execute function ruang_private.project_stage();
create function ruang_private.refresh_stages() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='INSERT' or new.data->'mastery' is distinct from old.data->'mastery' then
    update public.syllabus_nodes set stage=stage where user_id=new.user_id and odd_topic_id is not null;
  end if;
  return null;
end $$;
create trigger invalidate_review_count after insert or update of data or delete on public.odd_library_workspaces
  for each row execute function public.focus_changed();
create trigger refresh_stages after insert or update of data on public.odd_library_workspaces
  for each row execute function ruang_private.refresh_stages();
update public.syllabus_nodes set stage=stage where odd_topic_id is not null;
create function ruang_private.check_task_topic() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.topic_id is not null and not exists (
    select from public.odd_library_workspaces w,jsonb_array_elements(w.data->'topics') t
    where w.user_id=new.user_id and t->>'id'=new.topic_id
  ) then raise exception 'Invalid task topic' using errcode='22023'; end if;
  return new;
end $$;
create trigger check_task_topic before insert or update of topic_id on public.tasks
  for each row execute function ruang_private.check_task_topic();

create function ruang_private.validate_reviews() returns trigger
language plpgsql set search_path='' as $$
declare items jsonb:=coalesce(new.data->'reviews','[]'); r jsonb;
begin
  if jsonb_typeof(items)<>'array' or jsonb_array_length(items)>10000 or
     (select count(*)<>count(distinct value->>'topicId') from jsonb_array_elements(items)) then
    raise exception 'Invalid review schedule' using errcode='22023';
  end if;
  for r in select value from jsonb_array_elements(items) loop
    if not exists(select from jsonb_array_elements(new.data->'topics') t where t->>'id'=r->>'topicId')
       or coalesce(r->>'due','') !~ '^\d{4}-\d{2}-\d{2}$' or (r->>'due')::date is null
       or jsonb_typeof(r->'interval') is distinct from 'number' or (r->>'interval')::integer not between 0 and 365 then
      raise exception 'Invalid review' using errcode='22023';
    end if;
  end loop;
  return new;
end $$;
create trigger validate_reviews before insert or update of data on public.odd_library_workspaces
  for each row execute function ruang_private.validate_reviews();

-- Retire only the interval that committed. A stale page cannot re-open it with a delayed checkpoint.
create function ruang_private.guard_timer() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' and (new.updated_at<old.updated_at or
    (new.updated_at=old.updated_at and coalesce((new.draft->>'lastTickAt')::bigint,0)<coalesce((old.draft->>'lastTickAt')::bigint,0)))
    then return null; end if;
  if exists(select from public.study_sessions where user_id=new.user_id and id=new.draft#>>'{timer,active,id}')
     or exists(select from public.breaks where user_id=new.user_id and id=new.draft#>>'{timer,rest,id}') then return null; end if;
  return new;
end $$;
create trigger guard_timer before insert or update on public.active_timer
  for each row execute function ruang_private.guard_timer();
alter function public.focus_save_interval(jsonb,boolean,boolean) rename to save_interval_base;
create function public.focus_save_interval(p_row jsonb,p_edit boolean,p_break boolean) returns void
language plpgsql security invoker set search_path='' as $$
declare uid uuid:=public.focus_member_id(); stamp timestamptz:=clock_timestamp();
begin
  perform public.save_interval_base(p_row,p_edit,p_break);
  if not p_edit then
    if not p_break and p_row ? 'context' then
      update public.study_sessions set context=p_row->'context'
        where user_id=uid and id=p_row->>'id' and context is null;
    end if;
    update public.user_client_state c set timer_pending=(
      select coalesce(jsonb_agg(item),'[]') from jsonb_array_elements(c.timer_pending) item
        where item->>'id' is distinct from p_row->>'id'
      ) where c.user_id=uid and c.timer_pending @> jsonb_build_array(jsonb_build_object('id',p_row->>'id'));
    update public.active_timer set updated_at=greatest(stamp,updated_at+interval '1 millisecond'),
      draft=jsonb_build_object('version',1,'timer',null,'updatedAt',
        floor(extract(epoch from greatest(stamp,updated_at+interval '1 millisecond'))*1000))
      where user_id=uid and draft->'timer'->(case when p_break then 'rest' else 'active' end)->>'id'=p_row->>'id';
  end if;
end $$;

create function public.save_reflection(p_id text,p_reflection jsonb) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
  if jsonb_typeof(p_reflection) is distinct from 'object' or length(p_reflection->>'next')>160 then
    raise exception 'Invalid reflection' using errcode='22023';
  end if;
  update public.study_sessions set context=coalesce(context,'{}')||jsonb_build_object('reflection',p_reflection)
    where user_id=public.focus_member_id() and id=p_id;
  if not found then raise exception 'Session unavailable' using errcode='PT409'; end if;
  return true;
end $$;
revoke all on function public.save_reflection(text,jsonb) from public,anon;
grant execute on function public.save_reflection(text,jsonb) to authenticated;

create function public.topic_history(p_topic_id text) returns jsonb
language sql stable security invoker set search_path='' as $$
  with history as (
    select s.id,s.subject_id,sum(p.seconds) as seconds,(s.segments->-1->>1)::bigint as ended
    from public.study_sessions s join public.focus_parts p on s.user_id=p.user_id and s.id=p.item and p.source='study'
    where s.user_id=public.focus_member_id() and s.topic_id=p_topic_id group by s.user_id,s.id
  ) select jsonb_build_object('totalSeconds',coalesce(sum(seconds),0),'count',count(*),'sessions',
    coalesce((select jsonb_agg(jsonb_build_object('id',id,'subjectId',subject_id,'seconds',seconds,'endedAt',ended)
      order by ended desc,id) from (select * from history order by ended desc,id limit 10) h),'[]'))
    from history
$$;

alter function public.focus_workspace(jsonb) rename to workspace_base;
create function public.focus_workspace(p_request jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare result jsonb:=public.workspace_base(p_request); uid uuid:=public.focus_member_id();
  lo date; hi date; summary jsonb; d date:=(p_request->>'day')::date;
begin
  if result->'viewMeta' is null then return result; end if;
  if p_request->>'view'='stats' then
    lo:=(p_request->>'start')::date; hi:=(p_request->>'end')::date;
    select jsonb_build_object(
      'planned',coalesce(sum(estimate_minutes),0),'done',count(*) filter(where status='done'),'tasks',count(*),
      'subjects',(select jsonb_object_agg(subject_id,last_day) from (
        select subject_id,max(day) last_day from public.focus_parts where user_id=uid and source<>'break'
          and day<=hi and subject_id is not null group by subject_id) x),
      'interruptions',(select coalesce(sum((context->>'interruptions')::int),0) from public.study_sessions
        where user_id=uid and id in (select item from public.focus_parts where user_id=uid and source='study' and day between lo and hi)),
      'peakHour',(select extract(hour from timezone(coalesce((select time_zone from public.user_settings where user_id=uid),'Asia/Singapore'),
           to_timestamp((s.segments->0->>0)::bigint/1000.0)))::int h
        from public.study_sessions s where s.user_id=uid and s.segments->0 is not null
          and s.id in (select item from public.focus_parts where user_id=uid and source='study' and day between lo and hi)
        group by h order by count(*) desc,h limit 1),
      'accuracy',(select round(100*sum((r->>'correct')::numeric)/nullif(sum((r->>'correct')::numeric+(r->>'wrong')::numeric),0))
        from public.practice_attempts a,jsonb_array_elements(a.results) r where user_id=uid and date between lo::text and hi::text
        and r->>'correct' ~ '^[0-9]+$' and r->>'wrong' ~ '^[0-9]+$')
    ) into summary from public.tasks where user_id=uid and date between lo::text and hi::text;
    result:=jsonb_set(result,'{viewMeta,review}',summary);
  elsif p_request->>'view'='timer' then
    result:=jsonb_set(result,'{viewMeta,dueCount}',to_jsonb((
      with library as (select data from public.odd_library_workspaces where user_id=uid),
        schedule as (select r->>'topicId' id,r->>'due' due from library,jsonb_array_elements(data->'reviews') r),
        reviewing as (select m->>'topicId' id from library,jsonb_array_elements(data->'mastery') m where m->>'level'='reviewing')
      select count(*) from library,jsonb_array_elements(data->'topics') t
        left join schedule s on s.id=t->>'id'
        left join reviewing m on m.id=t->>'id'
      where t->>'archived' is distinct from 'true'
        and (s.due<=coalesce(p_request->>'today',d::text) or (s.id is null and m.id is not null))
    )));
    result:=jsonb_set(result,'{viewMeta,taskSeconds}',coalesce((select jsonb_object_agg(task,seconds) from (
      select s.context->>'taskId' task,sum(p.seconds) seconds from public.study_sessions s
      join public.focus_parts p on p.user_id=s.user_id and p.item=s.id and p.source='study'
      where s.user_id=uid and s.context->>'taskId' is not null and p.day=d group by 1) x),'{}'));
  end if;
  return result;
end $$;

-- Replace only study records, the library and preferences. Leave login, reader positions,
-- old archives and live timers alone. The pre-restore snapshot and restore commit together.
create function public.restore_study_backup(p_id text,p_checksum text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
  uid uuid:=public.focus_member_id(); b jsonb; safety jsonb; tab text; lib jsonb; rev bigint;
  prefs jsonb;
begin
  if uid is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
  select payload into b from public.client_backups where user_id=uid and id=p_id::uuid and checksum=p_checksum
    and kind in ('full','manual') and checksum=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
  if b->>'version' is distinct from '1' or jsonb_typeof(b->'focus') is distinct from 'object'
      or not (b ? 'odd_library_workspaces') then raise exception 'Invalid snapshot'; end if;
  perform 1 from public.active_timer where user_id=uid for update;
  if exists(select from public.active_timer where user_id=uid and draft->>'timer' is not null)
    or exists(select from public.user_client_state where user_id=uid and timer_pending<>'[]') then
    raise exception 'Finish or sync your timer first' using errcode='PT409';
  end if;
  safety:=public.create_user_backup('full','Before study restore');
  lib:=b#>'{odd_library_workspaces,data}';
  select revision into rev from public.odd_library_workspaces where user_id=uid;
  if lib is null and rev is not null then
    lib:=jsonb_build_object('version',1,'ownerId',uid,'updatedAt',floor(extract(epoch from now())*1000)) ||
      '{"subjects":[],"topics":[],"collections":[],"mastery":[],"roadmaps":[],"tryouts":[],"resources":[],"notes":[],"legacy":{"stageRecords":[],"tryoutIds":[]}}';
  end if;
  if lib is not null then perform public.save_odd_library(lib,coalesce(rev,0),uid); end if;
  foreach tab in array array['study_sessions','breaks','syllabus_nodes','subjects','tasks','ddays','day_offs',
                              'focus_arcs','practice_attempts','practice_volumes','study_days'] loop
    if jsonb_typeof(b->'focus'->tab) is distinct from 'array' then raise exception 'Incomplete snapshot'; end if;
    execute format('delete from public.%I where user_id=$1',tab) using uid;
    execute format('insert into public.%1$I select (jsonb_populate_record(null::public.%1$I,
       jsonb_build_object(''created_at'',now()) || rowdata || jsonb_build_object(''user_id'',$1))).*
       from jsonb_array_elements($2) rowdata',tab) using uid,b->'focus'->tab;
  end loop;
  delete from public.user_settings where user_id=uid;
  if b#>>'{focus,user_settings}' is not null then
    insert into public.user_settings select (jsonb_populate_record(null::public.user_settings,
      b#>'{focus,user_settings}'||jsonb_build_object('user_id',uid))).*;
  end if;
  prefs:=b->'user_client_state';
  if jsonb_typeof(prefs)='object' then
    update public.user_client_state set topic_subject_map='{}',study_options='{}' where user_id=uid;
    perform public.save_user_client_state(prefs-'timer_claims'-'timer_pending');
  end if;
  return safety;
end $$;
revoke all on function public.restore_study_backup(text,text),public.topic_history(text),
  public.focus_workspace(jsonb),public.save_user_client_state(jsonb),public.focus_save_interval(jsonb,boolean,boolean) from public,anon;
grant execute on function public.restore_study_backup(text,text),public.topic_history(text),
  public.focus_workspace(jsonb),public.save_user_client_state(jsonb),public.focus_save_interval(jsonb,boolean,boolean) to authenticated;
commit;
