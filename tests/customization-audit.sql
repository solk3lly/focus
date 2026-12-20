-- Run as focus_owner with psql -X -v ON_ERROR_STOP=1 -d focus_web_check.
-- Report all independent discrepancies before the final assertion. No commits.
begin;
do $$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
  sa uuid:=gen_random_uuid(); sb uuid:=gen_random_uuid();
  snap jsonb; payload jsonb; r jsonb; bad text[]:='{}';
  t bigint:=extract(epoch from timestamptz '2026-12-20 03:30+08')*1000;
  n int; x numeric; i int; reason text;
begin
  if current_database()<>'focus_web_check' then raise exception 'Use focus_web_check only'; end if;
  insert into auth.users(id) values(a),(b);
  insert into auth.sessions(id,user_id) values(sa,a),(sb,b);
  perform set_config('role','authenticated',true);
  perform set_config('focus.user_id',a::text,true);
  perform set_config('focus.session_id',sa::text,true);
  insert into public.user_settings(day_start_hour) values(5);
  insert into public.subjects(id,name,color) values('m','Algebra','biru');
  perform public.focus_save_interval(jsonb_build_object('id','early','kind','manual','subject_id','m',
      'segments',jsonb_build_array(jsonb_build_array(t,t+3600000))),false,false);
  foreach i in array array[5,3,0,12,5,3] loop
    update public.user_settings set day_start_hour=i;
    select sum(study) into x from public.focus_days(a,'2026-12-19','2026-12-20')
      where day=case when i<=3 then date '2026-12-20' else date '2026-12-19' end;
    if x is distinct from 3600 then raise exception 'Rebuild hour %, seconds %',i,x; end if;
  end loop;
  raise notice 'PASS six changes of boundary with 3600 s in the expected bucket';
  select sum(seconds) into x from public.focus_split_at(
    jsonb_build_array(jsonb_build_array((extract(epoch from timestamptz '2026-11-01 05:10Z')*1000)::bigint,
      (extract(epoch from timestamptz '2026-11-01 05:40Z')*1000)::bigint)),
    'America/New_York',1);
  raise notice 'New York first 01:10–01:40, boundary 01:00: % of 1800 seconds',x;
  if x is distinct from 1800 then bad:=bad||array['fold']; end if;
  perform public.save_user_client_state('{"ui_preferences":{"streakFreezePerMonth":1,"privacyMode":true,"hiddenCards":["days"]}}');
  insert into public.study_days(date,duration_seconds) values('2026-12-18',5400);
  insert into public.streak_freezes(date,month_key) values('2026-12-19','2026-12');
  r:=public.focus_workspace('{"view":"timer","day":"2026-12-20"}');
  raise notice 'Qualified 18th, frozen 19th, qualified 20th: streak % of 2',r#>>'{viewMeta,streak}';
  if r#>>'{viewMeta,streak}' is distinct from '2' then bad:=bad||array['freeze-streak']; end if;
  begin
    insert into public.streak_freezes(date,month_key) values('2026-12-17','2026-12');
    bad:=bad||array['freeze-quota'];
  exception when check_violation or invalid_parameter_value then null;
  end;
  begin
    insert into public.reading_highlights(id,material_id,page_id,anchor_start,anchor_end,quote)
      select 'h'||k,'book','p1',0,3,'abc' from generate_series(1,1001) k;
    bad:=bad||array['highlight-cap'];
  exception when check_violation or invalid_parameter_value then null;
  end;
  delete from public.reading_highlights;
  insert into public.reading_highlights(id,material_id,page_id,anchor_start,anchor_end,quote)
    values('common','book','p1',0,3,'abc');
  perform set_config('focus.user_id',b::text,true);
  perform set_config('focus.session_id',sb::text,true);
  if exists(select from public.reading_highlights) or exists(select from public.streak_freezes)
    or exists(select from public.user_client_state where user_id=a) then raise exception 'Isolation failed'; end if;
  -- Reproduce the server's insert projection for an earlier client payload.
  begin
    insert into public.user_settings(daily_goal_minutes,streak_min_minutes,time_zone,day_start_hour,updated_at)
      select daily_goal_minutes,streak_min_minutes,time_zone,day_start_hour,updated_at
      from jsonb_populate_record(null::public.user_settings,
        '{"daily_goal_minutes":90,"streak_min_minutes":20,"time_zone":"Asia/Jakarta","updated_at":"2026-12-20T00:00:00Z"}');
  exception when not_null_violation then
    get stacked diagnostics reason=column_name;
    raise notice 'Earlier writer rejected: missing column %',reason;
    bad:=bad||array['legacy-writer'];
  end;
  perform public.save_user_client_state('{"ui_preferences":{"privacyMode":false}}');
  insert into public.reading_highlights(id,material_id,page_id,anchor_start,anchor_end,quote)
    values('common','book','p1',0,3,'def');
  insert into public.streak_freezes(date,month_key) values('2026-12-19','2026-12');
  delete from public.streak_freezes where date='2026-12-19';
  perform set_config('focus.user_id',a::text,true);
  perform set_config('focus.session_id',sa::text,true);
  if (select quote from public.reading_highlights where id='common') is distinct from 'abc'
    or not exists(select from public.streak_freezes where date='2026-12-19')
    or (select ui_preferences->>'privacyMode' from public.user_client_state) is distinct from 'true'
    then raise exception 'Account A changed'; end if;
  raise notice 'PASS two users, same IDs/dates, independent settings, highlights and freezes';
  snap:=public.create_user_backup('full','Synthetic');
  select c.payload into payload from public.client_backups c where c.id=(snap->>'id')::uuid;
  if payload#>>'{focus,user_settings,day_start_hour}' is distinct from '3' then raise exception 'Snapshot incomplete'; end if;
  update public.user_settings set day_start_hour=8;
  perform public.restore_study_backup(snap->>'id',snap->>'checksum');
  if (select day_start_hour from public.user_settings) is distinct from 3 then raise exception 'Current restore failed'; end if;
  raise notice 'PASS current full backup restores hour 3';
  payload:=payload #- '{focus,user_settings,day_start_hour}';
  insert into public.client_backups(kind,payload,checksum) values('full',payload,encode(sha256(convert_to(payload::text,'UTF8')),'hex'))
    returning jsonb_build_object('id',id,'checksum',checksum) into snap;
  begin
    perform public.restore_study_backup(snap->>'id',snap->>'checksum');
    if (select day_start_hour from public.user_settings) is distinct from 5 then bad:=bad||array['legacy-default']; end if;
  exception when not_null_violation then
    get stacked diagnostics reason=column_name;
    raise notice 'Older snapshot restore rejected: missing column %',reason;
    bad:=bad||array['legacy-restore'];
  end;
  select count(*) into n from public.study_sessions where id='early';
  if n<>1 then raise exception 'Unexpected session count after restore'; end if;
  raise notice 'Session count after restore checks: %',n;
  perform set_config('audit.discrepancies',array_to_string(bad,','),true);
end $$;
select current_setting('audit.discrepancies') as discrepancies,
       (current_setting('audit.discrepancies') <> '') as failed \gset
\echo Discrepancies: :discrepancies
rollback;
\if :failed
  do $$ begin raise exception 'Customization expectations failed (transaction already rolled back)'; end $$;
\endif
