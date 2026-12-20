begin;
do $$
declare
  total_5 double precision;
  total_3 double precision;
  d_5 date;
  d_3 date;
  s_ms bigint := (extract(epoch from timestamptz '2026-12-20 03:30+08') * 1000)::bigint;
  e_ms bigint := (extract(epoch from timestamptz '2026-12-20 04:30+08') * 1000)::bigint;
  parts jsonb := jsonb_build_array(jsonb_build_array(s_ms, e_ms));
  uid1 uuid := gen_random_uuid();
  uid2 uuid := gen_random_uuid();
  sid1 uuid := gen_random_uuid();
  sid2 uuid := gen_random_uuid();
  cnt integer;
begin
  -- Verify user_settings.day_start_hour exists and enforces 0..12
  insert into auth.users(id) values (uid1), (uid2);
  insert into auth.sessions(id, user_id) values (sid1, uid1), (sid2, uid2);
  insert into public.user_settings(user_id, day_start_hour) values (uid1, 3);
  select day, seconds into d_5, total_5 from public.focus_split_at(parts, 'Asia/Singapore', 5);
  select day, seconds into d_3, total_3 from public.focus_split_at(parts, 'Asia/Singapore', 3);
  if d_5 <> date '2026-12-19' then raise exception 'expected 2026-12-19 for hour 5, got %', d_5; end if;
  if d_3 <> date '2026-12-20' then raise exception 'expected 2026-12-20 for hour 3, got %', d_3; end if;
  if abs(total_5 - 3600) > 1 or abs(total_3 - 3600) > 1 then raise exception 'duration mismatch'; end if;

  -- Legacy 2-arg wrapper remains unambiguous
  select day into d_5 from public.focus_split(parts, 'Asia/Singapore');
  if d_5 <> date '2026-12-19' then raise exception 'wrapper focus_split changed unexpectedly: %', d_5; end if;

  -- Verify streak_freezes RLS isolation
  insert into public.streak_freezes(user_id, date, month_key) values (uid1, date '2026-12-19', '2026-12');
  perform set_config('role', 'authenticated', true);
  perform set_config('focus.user_id', uid2::text, true);
  perform set_config('focus.session_id', sid2::text, true);
  select count(*) into cnt from public.streak_freezes;
  if cnt <> 0 then raise exception 'RLS leaked streak_freezes across users'; end if;
end $$;
rollback;
