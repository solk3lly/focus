alter table public.user_client_state add column ui_preferences jsonb not null default '{}'
  check(jsonb_typeof(ui_preferences)='object' and octet_length(ui_preferences::text)<=262144);

create function ruang_private.jsonb_deep_merge(base jsonb,patch jsonb,depth integer default 0)
returns jsonb language plpgsql immutable set search_path='' as $$
declare k text; v jsonb; result jsonb:='{}';
begin
  if depth>6 then raise exception 'Preferences too deep' using errcode='22023'; end if;
  if jsonb_typeof(patch)='array' then
    return (select coalesce(jsonb_agg(ruang_private.jsonb_deep_merge(null,value,depth+1)),'[]')
      from jsonb_array_elements(patch));
  end if;
  if jsonb_typeof(patch)<>'object' then return patch; end if;
  if jsonb_typeof(base)='object' then result:=base; end if;
  for k,v in select * from jsonb_each(patch) loop
    if k in ('__proto__','constructor','prototype') then continue; end if;
    if v='"__unset__"' then result:=result-k;
    else result:=jsonb_set(result,array[k],ruang_private.jsonb_deep_merge(result->k,v,depth+1)); end if;
  end loop;
  return result;
end $$;
revoke all on function ruang_private.jsonb_deep_merge(jsonb,jsonb,integer) from public,anon,authenticated;

-- Only the pure JSON operation needs access to the private schema. Row writes retain RLS.
create function public.merge_ui_preferences(base jsonb,patch jsonb,removed jsonb)
returns jsonb language plpgsql immutable security definer set search_path='' as $$
declare path text;
begin
  if jsonb_typeof(patch)<>'object' or jsonb_typeof(removed)<>'array'
    or jsonb_array_length(removed)>128 or octet_length(patch::text)>262144 then
    raise exception 'Invalid preferences' using errcode='22023';
  end if;
  base:=ruang_private.jsonb_deep_merge(base,patch);
  for path in select jsonb_array_elements_text(removed) loop
    if path is null or path !~ '^[A-Za-z0-9_:-]+([.][A-Za-z0-9_:-]+){0,5}$' then
      raise exception 'Invalid unset path' using errcode='22023';
    end if;
    base:=base #- string_to_array(path,'.');
  end loop;
  return base;
end $$;

create or replace function public.save_user_client_state(p_patch jsonb) returns jsonb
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
  -- save_client_base has locked the current member row, including on the first insert.
  if p_patch ?| array['ui_preferences','ui_preferences_unset'] then
    update public.user_client_state set ui_preferences=public.merge_ui_preferences(
      ui_preferences,coalesce(p_patch->'ui_preferences','{}'),coalesce(p_patch->'ui_preferences_unset','[]'))
      where user_id=public.focus_member_id() returning to_jsonb(user_client_state)-'user_id' into saved;
  end if;
  return saved;
end $$;

create or replace function public.restore_study_backup(p_id text,p_checksum text) returns jsonb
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
  update public.user_client_state set topic_subject_map='{}',study_options='{}',ui_preferences='{}' where user_id=uid;
  if jsonb_typeof(prefs)='object' then
    perform public.save_user_client_state(prefs-'timer_claims'-'timer_pending');
  end if;
  return safety;
end $$;
revoke all on function public.merge_ui_preferences(jsonb,jsonb,jsonb),public.save_user_client_state(jsonb),
  public.restore_study_backup(text,text) from public,anon;
grant execute on function public.merge_ui_preferences(jsonb,jsonb,jsonb),public.save_user_client_state(jsonb),
  public.restore_study_backup(text,text) to authenticated;
