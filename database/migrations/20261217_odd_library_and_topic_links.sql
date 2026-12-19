-- Private Odd Subject library document and explicit Focus topic links.
begin;

create table if not exists public.odd_library_workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null,
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  constraint odd_library_budget check (octet_length(data::text) <= 4194304)
);
alter table public.odd_library_workspaces enable row level security;
drop policy if exists "Read own Odd library" on public.odd_library_workspaces;
create policy "Read own Odd library" on public.odd_library_workspaces
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.odd_library_workspaces from public, anon, authenticated;
grant select on public.odd_library_workspaces to authenticated;

create or replace function ruang_private.odd_library_shape(d jsonb)
returns boolean language plpgsql immutable security invoker set search_path='' as $$
declare x jsonb; k text;
begin
  if jsonb_typeof(d) is distinct from 'object' or d->>'version' is distinct from '1' then return false; end if;
  foreach k in array array['subjects','topics','collections','mastery','roadmaps','tryouts','resources','notes'] loop
    if jsonb_typeof(d->k) is distinct from 'array' then return false; end if;
  end loop;
  foreach k in array array['subjects','topics','collections','roadmaps','tryouts','resources','notes'] loop
    if (select count(*) <> count(distinct value->>'id') from jsonb_array_elements(d->k)) then return false; end if;
  end loop;
  if (select count(*) <> count(distinct value->>'topicId') from jsonb_array_elements(d->'mastery')) then return false; end if;
  if jsonb_array_length(d->'subjects') > 500 or jsonb_array_length(d->'topics') > 10000 or
     jsonb_array_length(d->'collections') > 2000 or jsonb_array_length(d->'mastery') > 10000 or
     jsonb_array_length(d->'roadmaps') > 1000 or jsonb_array_length(d->'tryouts') > 20000 or jsonb_array_length(d->'resources') > 10000 or
     jsonb_array_length(d->'notes') > 10000 then return false; end if;
  for x in select value from jsonb_array_elements(d->'subjects') loop
    if coalesce(x->>'id','') !~ '^[A-Za-z0-9_-]{1,100}$' or length(btrim(coalesce(x->>'title',''))) not between 1 and 160 then return false; end if;
  end loop;
  for x in select value from jsonb_array_elements(d->'topics') loop
    if coalesce(x->>'id','') !~ '^[A-Za-z0-9_-]{1,100}$' or coalesce(x->>'subjectId','') !~ '^[A-Za-z0-9_-]{1,100}$' or length(btrim(coalesce(x->>'title',''))) not between 1 and 160 then return false; end if;
    if not exists(select 1 from jsonb_array_elements(d->'subjects') s where s->>'id'=x->>'subjectId') then return false; end if;
  end loop;
  for x in select value from jsonb_array_elements(d->'collections') loop
    if x->>'kind'='catalog' then
      if coalesce(x->>'catalogId','') !~ '^[A-Za-z0-9_-]{1,100}$' then return false; end if;
    elsif x->>'kind'='personal' then
      if jsonb_typeof(x->'subjectIds') is distinct from 'array' or jsonb_typeof(x->'topicIds') is distinct from 'array' then return false; end if;
      if exists(select 1 from jsonb_array_elements_text(x->'subjectIds') i where not exists(select 1 from jsonb_array_elements(d->'subjects') s where s->>'id'=i)) or
         exists(select 1 from jsonb_array_elements_text(x->'topicIds') i where not exists(select 1 from jsonb_array_elements(d->'topics') t where t->>'id'=i)) then return false; end if;
    else return false;
    end if;
  end loop;
  for x in select value from jsonb_array_elements(d->'mastery') loop
    if not exists(select 1 from jsonb_array_elements(d->'topics') t where t->>'id'=x->>'topicId') or
       coalesce(x->>'level','') not in ('unlearned','learning','practicing','reviewing','mastered') or
       coalesce(x->>'updatedAt','') !~ '^\d+$' then return false; end if;
  end loop;
  for x in select value from jsonb_array_elements(d->'roadmaps') loop
    if jsonb_typeof(x->'topicIds') is distinct from 'array' then return false; end if;
    if x->>'kind'='catalog' then
      if coalesce(x->>'catalogId','') !~ '^[A-Za-z0-9_-]{1,100}$' then return false; end if;
    elsif (x->>'kind' is null or x->>'kind'='personal') then
      if jsonb_typeof(x->'prerequisites') is distinct from 'array' then return false; end if;
      if exists(select 1 from jsonb_array_elements_text(x->'topicIds') i where not exists(select 1 from jsonb_array_elements(d->'topics') t where t->>'id'=i)) then return false; end if;
      if exists(select 1 from jsonb_array_elements(x->'prerequisites') p where
        not exists(select 1 from jsonb_array_elements_text(x->'topicIds') i where i=p->>'topicId') or
        not exists(select 1 from jsonb_array_elements_text(x->'topicIds') i where i=p->>'requiresTopicId')) then return false; end if;
    else return false;
    end if;
  end loop;
  foreach k in array array['resources','notes'] loop
    for x in select value from jsonb_array_elements(d->k) loop
      if not exists(select 1 from jsonb_array_elements(d->'topics') t where t->>'id'=x->>'topicId') then return false; end if;
    end loop;
  end loop;
  for x in select value from jsonb_array_elements(d->'tryouts') loop
    if coalesce(x->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' or
       length(btrim(coalesce(x->>'platform',''))) not between 1 and 120 or
       jsonb_typeof(x->'scores') is distinct from 'object' or
       (select count(*) from jsonb_object_keys(x->'scores')) <> 7 or
       exists(select 1 from jsonb_each(x->'scores') s where s.key not in ('PU','PBM','PPU','PK','LBI','LBE','PM') or
         jsonb_typeof(s.value) <> 'number' or (s.value#>>'{}')::numeric < 0 or (s.value#>>'{}')::numeric > 10000) then return false; end if;
  end loop;
  if jsonb_typeof(d->'legacy') is distinct from 'object' or
     jsonb_typeof(d->'legacy'->'stageRecords') is distinct from 'array' or
     jsonb_typeof(d->'legacy'->'tryoutIds') is distinct from 'array' then return false; end if;
  for x in select value from jsonb_array_elements(d->'legacy'->'stageRecords') loop
    if coalesce(x->>'sourceId','') !~ '^[A-Za-z0-9_-]{1,100}$' or
       jsonb_typeof(x->'flags') is distinct from 'array' or jsonb_array_length(x->'flags') <> 3 or
       coalesce(x->>'stage','') not in ('unlearned','learning','practicing','reviewing') or
       exists(select 1 from jsonb_array_elements(x->'flags') f where jsonb_typeof(f) <> 'boolean') then return false; end if;
    if x->>'oddTopicId' is not null and not exists(select 1 from jsonb_array_elements(d->'topics') t where t->>'id'=x->>'oddTopicId') then return false; end if;
    if x ? 'previousMastery' and x->'previousMastery' <> 'null'::jsonb and
       (coalesce(x->'previousMastery'->>'level','') not in ('unlearned','learning','practicing','reviewing','mastered') or
        coalesce(x->'previousMastery'->>'updatedAt','') !~ '^\d+$') then return false; end if;
  end loop;
  if exists(select 1 from jsonb_array_elements_text(d->'legacy'->'tryoutIds') i where not exists(select 1 from jsonb_array_elements(d->'tryouts') t where t->>'id'=i)) then return false; end if;
  foreach k in array array['collections','roadmaps','tryouts','resources','notes'] loop
    for x in select value from jsonb_array_elements(d->k) loop
      if coalesce(x->>'id','') !~ '^[A-Za-z0-9_-]{1,100}$' then return false; end if;
    end loop;
  end loop;
  return true;
exception when others then return false;
end;
$$;
revoke all on function ruang_private.odd_library_shape(jsonb) from public, anon;
grant execute on function ruang_private.odd_library_shape(jsonb) to authenticated;

create or replace function ruang_private.save_odd_library(p_data jsonb, p_expected_revision bigint, p_expected_user_id uuid)
returns bigint language plpgsql security definer set search_path='' as $$
declare next_revision bigint; caller uuid := auth.uid();
begin
  if caller is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_expected_user_id is distinct from caller then raise exception 'ACCOUNT_CHANGED'; end if;
  if p_data->>'ownerId' is distinct from caller::text then raise exception 'ACCOUNT_CHANGED'; end if;
  if p_expected_revision is null or p_expected_revision < 0 or p_expected_revision >= 9007199254740991 then raise exception 'INVALID_REVISION'; end if;
  if octet_length(p_data::text) > 4194304 or not ruang_private.odd_library_shape(p_data) then raise exception 'INVALID_DATA'; end if;
  if p_expected_revision = 0 then
    insert into public.odd_library_workspaces(user_id,data,revision) values(caller,p_data,1)
      on conflict(user_id) do nothing returning revision into next_revision;
  else
    update public.odd_library_workspaces set data=p_data, revision=revision+1, updated_at=now()
      where user_id=caller and revision=p_expected_revision returning revision into next_revision;
  end if;
  if next_revision is null then raise exception 'CLOUD_CONFLICT'; end if;
  return next_revision;
end;
$$;
revoke all on function ruang_private.save_odd_library(jsonb,bigint,uuid) from public, anon;
grant execute on function ruang_private.save_odd_library(jsonb,bigint,uuid) to authenticated;
create or replace function public.save_odd_library(p_data jsonb, p_expected_revision bigint, p_expected_user_id uuid)
returns bigint language sql security invoker set search_path='' as $$
  select ruang_private.save_odd_library(p_data,p_expected_revision,p_expected_user_id);
$$;
revoke all on function public.save_odd_library(jsonb,bigint,uuid) from public, anon;
grant execute on function public.save_odd_library(jsonb,bigint,uuid) to authenticated;

alter table public.study_sessions add column if not exists topic_id text;
alter table public.syllabus_nodes add column if not exists odd_topic_id text;
alter table public.syllabus_nodes add column if not exists legacy_stage text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='focus_odd_legacy_stage' and conrelid='public.syllabus_nodes'::regclass) then
    alter table public.syllabus_nodes add constraint focus_odd_legacy_stage
      check (legacy_stage is null or legacy_stage in ('untouched','learning','practiced','reviewing','mastered')) not valid;
  end if;
end $$;

create or replace function ruang_private.focus_check_odd_topic()
returns trigger language plpgsql security invoker set search_path='' as $$
declare linked_topic text; row_json jsonb;
begin
  row_json := to_jsonb(new);
  linked_topic := case when tg_table_name='study_sessions' then row_json->>'topic_id' else row_json->>'odd_topic_id' end;
  if tg_table_name='study_sessions' and linked_topic is not null and not exists (
    select 1 from public.odd_library_workspaces w,
      jsonb_array_elements(w.data->'topics') t
    where w.user_id = new.user_id and t->>'id' = linked_topic
  ) then
    new := jsonb_populate_record(new, jsonb_build_object('topic_id',null));
    return new;
  end if;
  if tg_table_name='syllabus_nodes' and linked_topic is not null and not exists (
    select 1 from public.odd_library_workspaces w,
      jsonb_array_elements(w.data->'topics') t
    where w.user_id = new.user_id and t->>'id' = linked_topic
  ) then raise exception 'INVALID_TOPIC'; end if;
  return new;
end;
$$;
revoke all on function ruang_private.focus_check_odd_topic() from public, anon;
drop trigger if exists focus_check_odd_topic on public.study_sessions;
create trigger focus_check_odd_topic before insert or update of topic_id,user_id
  on public.study_sessions for each row execute function ruang_private.focus_check_odd_topic();
drop trigger if exists focus_check_odd_topic on public.syllabus_nodes;
create trigger focus_check_odd_topic before insert or update of odd_topic_id,user_id
  on public.syllabus_nodes for each row execute function ruang_private.focus_check_odd_topic();

-- Keep the saved Focus interval and its optional Odd topic in one write.
create or replace function public.focus_save_interval(p_row jsonb,p_edit boolean,p_break boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare
  uid uuid := auth.uid();
  key text := p_row->>'id';
  subj text := p_row->>'subject_id';
  style text := p_row->>'kind';
  topic text := nullif(p_row->>'topic_id','');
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
  if topic is not null and not exists (
    select 1 from public.odd_library_workspaces w, jsonb_array_elements(w.data->'topics') t
    where w.user_id=uid and t->>'id'=topic
  ) then topic := null; end if;
  if p_edit then
    update public.study_sessions set subject_id=subj,subject_name=p_row->>'subject_name',kind=style,
      date=p_row->>'date',start_time=p_row->>'start_time',duration_seconds=(p_row->>'duration_seconds')::float8,
      segments=parts,topic_id=topic where user_id=uid and id=key;
    if not found then raise exception 'Session no longer exists' using errcode='PT409'; end if;
  else
    if style not in ('manual','timer') then raise exception 'Invalid session type' using errcode='22023'; end if;
    insert into public.study_sessions(user_id,id,subject_id,kind,segments,topic_id)
      values(uid,key,subj,style,parts,topic) on conflict(user_id,id) do nothing;
    if not found and not exists(select 1 from public.study_sessions where user_id=uid and id=key
      and subject_id=subj and kind=style and segments=parts and topic_id is not distinct from topic) then
      raise exception 'Session ID is already in use' using errcode='23505';
    end if;
  end if;
end $$;
revoke execute on function public.focus_save_interval(jsonb,boolean,boolean) from public,anon;
grant execute on function public.focus_save_interval(jsonb,boolean,boolean) to authenticated;

commit;
