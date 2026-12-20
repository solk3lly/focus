begin;
do $$
declare
  u uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
  other_user uuid:=gen_random_uuid(); other_session uuid:=gen_random_uuid(); d jsonb; result jsonb;
begin
  insert into auth.users(id) values(u),(other_user);
  insert into auth.sessions(id,user_id) values(sid,u),(other_session,other_user);
  perform set_config('role','authenticated',true);
  perform set_config('focus.user_id',u::text,true);
  perform set_config('focus.session_id',sid::text,true);
  perform ui_preferences from public.user_client_state;
  perform public.save_user_client_state('{"ui_preferences":{"theme":{"density":"compact","contrast":110}}}');
  result:=public.save_user_client_state('{"ui_preferences":{"timer":{"direction":"countup"},"theme":{"font":"mono"}},"ui_preferences_unset":["theme.contrast"]}');
  assert result->'ui_preferences'='{"timer":{"direction":"countup"},"theme":{"density":"compact","font":"mono"}}';
  assert not result ? 'user_id';
  for d in select unnest(array['[]'::jsonb, jsonb_build_object('a',repeat('x',262144)),'{"a":{"b":{"c":{"d":{"e":{"f":{"g":1}}}}}}}']) loop
    begin
      perform public.save_user_client_state(jsonb_build_object('ui_preferences',d));
      raise exception 'Invalid patch accepted';
    exception when invalid_parameter_value or check_violation then null;
    end;
  end loop;
  result:=public.create_user_backup('full','snapshot');
  perform public.save_user_client_state('{"ui_preferences":{"other":true}}');
  perform public.restore_study_backup(result->>'id',result->>'checksum');
  assert (select ui_preferences ? 'theme' and not ui_preferences ? 'other' from public.user_client_state);
  select payload #- '{user_client_state,ui_preferences}' into d from public.client_backups where id=(result->>'id')::uuid;
  insert into public.client_backups(kind,payload,checksum) values('full',d,encode(sha256(convert_to(d::text,'UTF8')),'hex'))
    returning jsonb_build_object('id',id,'checksum',checksum) into result;
  perform public.restore_study_backup(result->>'id',result->>'checksum');
  assert (select ui_preferences='{}' from public.user_client_state);
  perform set_config('focus.user_id',other_user::text,true);
  perform set_config('focus.session_id',other_session::text,true);
  assert not exists(select from public.user_client_state where user_id=u);
end $$;
rollback;
