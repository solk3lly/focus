begin;
do $$
declare
  u uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
  other_user uuid:=gen_random_uuid(); other_session uuid:=gen_random_uuid(); d jsonb; result jsonb;
  command jsonb:='{"id":"x","subject_id":"m","kind":"timer","segments":[[1000,61000]],"topic_id":"t","context":{"taskId":"work"}}';
begin
  insert into auth.users(id) values(u),(other_user);
  insert into auth.sessions(id,user_id) values(sid,u),(other_session,other_user);
  perform set_config('role','authenticated',true);
  perform set_config('focus.user_id',u::text,true);
  perform set_config('focus.session_id',sid::text,true);
  result:=public.save_user_client_state('{"study_options":{"autoBreak":true}}');
  assert result#>>'{study_options,autoBreak}'='true';
  insert into public.subjects(id,name,color) values('m','Math','biru');
  d:='{"version":1,"subjects":[{"id":"s","title":"Math"}],"topics":[{"id":"t","subjectId":"s","title":"Sets"}],"mastery":[],"roadmaps":[],"collections":[],"tryouts":[],"notes":[],"resources":[],"legacy":{"stageRecords":[],"tryoutIds":[]}}';
  d:=d||jsonb_build_object('ownerId',u);
  perform public.save_odd_library(d,0,u);
  insert into public.syllabus_nodes(id,subject_id,title,stage,odd_topic_id) values('n','m','Sets','learning','t');
  assert (select stage='untouched' and legacy_stage='learning' from public.syllabus_nodes where id='n');
  d:=d||'{"mastery":[{"topicId":"t","level":"mastered","updatedAt":1}],"reviews":[{"topicId":"t","due":"2026-12-19","interval":3}]}';
  perform public.save_odd_library(d,1,u);
  assert (select stage='mastered' from public.syllabus_nodes where id='n');
  update public.syllabus_nodes set stage='learning' where id='n';
  assert (select stage='mastered' from public.syllabus_nodes where id='n');
  update public.syllabus_nodes set odd_topic_id=null where id='n';
  assert (select stage='learning' and legacy_stage is null from public.syllabus_nodes where id='n');
  begin
    perform public.save_odd_library(d||'{"reviews":[{"topicId":"missing","interval":1,"due":"2026-12-18"}]}',2,u);
    raise exception 'invalid review accepted';
  exception when invalid_parameter_value then null;
  end;
  insert into public.active_timer(draft) values('{"updatedAt":5,"timer":{"active":{"id":"x"}}}');
  begin
    perform public.focus_save_interval(command||'{"segments":[[1,2]]}',false,false);
    raise exception 'invalid interval accepted';
  exception when invalid_parameter_value then null;
  end;
  assert (select draft#>>'{timer,active,id}'='x' from public.active_timer);
  perform public.save_user_client_state('{"timer_pending":[{"id":"x"},{"id":"other"}]}');
  perform public.save_user_client_state('{"timer_pending":[]}');
  assert (select jsonb_array_length(timer_pending)=2 from public.user_client_state);
  perform public.focus_save_interval(command,false,false);
  assert (select timer_pending='[{"id":"other"}]' from public.user_client_state);
  perform public.save_user_client_state('{"timer_pending":[],"timer_removed":["other"]}');
  perform public.save_reflection('x','{"next":"Repeat"}');
  assert (select context#>>'{reflection,next}'='Repeat' from public.study_sessions where id='x');
  perform public.focus_save_interval(command,false,false);
  assert (select count(*) from public.study_sessions)=1;
  assert (select draft->>'timer' is null from public.active_timer);
  update public.active_timer set draft='{"timer":{"active":{"id":"x"}}}',updated_at=clock_timestamp()+interval '1 second';
  assert (select draft->>'timer' is null from public.active_timer);
  assert (public.topic_history('t')->>'totalSeconds')::numeric=60;
  result:=public.focus_workspace('{"view":"stats","day":"2026-12-19","start":"2026-12-01","end":"2026-12-19"}');
  assert result#>'{viewMeta,review}' is not null;
  insert into public.tasks(id,title,status,subject_id,date,estimate_minutes,topic_id)
    values('work','Practice','todo','m','1970-01-01',40,'t');
  result:=public.focus_workspace('{"view":"timer","day":"1970-01-01"}');
  assert (result#>>'{viewMeta,taskSeconds,work}')::numeric=60;
  result:=public.focus_workspace('{"view":"timer","day":"2026-12-19"}');
  assert (result#>>'{viewMeta,dueCount}')::int=1;
  result:=public.focus_workspace('{"view":"stats","day":"1970-01-01","start":"1970-01-01","end":"1970-01-01"}');
  assert (result#>>'{viewMeta,review,planned}')::numeric=40;
  assert (result#>>'{viewMeta,review,peakHour}')::int=extract(hour from timezone('Asia/Singapore',to_timestamp(1)));
  result:=public.create_user_backup('full','test');
  begin
    perform public.restore_study_backup(result->>'id','not-the-checksum');
    raise exception 'bad checksum accepted';
  exception when raise_exception then
    if sqlerrm <> 'Invalid snapshot' then raise; end if;
  end;
  delete from public.study_sessions;
  perform public.restore_study_backup(result->>'id',result->>'checksum');
  assert (select count(*) from public.study_sessions)=1;
  assert (select count(*) from public.client_backups)=2;
  perform set_config('focus.user_id',other_user::text,true);
  perform set_config('focus.session_id',other_session::text,true);
  assert (public.topic_history('t')->>'count')::int=0;
  begin
    perform public.restore_study_backup(result->>'id',result->>'checksum');
    raise exception 'foreign restore accepted';
  exception when raise_exception then
    if sqlerrm <> 'Invalid snapshot' then raise; end if;
  end;
  assert not exists(select from public.client_backups);
end $$;
rollback;
