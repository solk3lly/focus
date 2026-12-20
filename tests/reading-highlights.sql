begin;
do $$
declare
  u1 uuid := gen_random_uuid();
  u2 uuid := gen_random_uuid();
  s1 uuid := gen_random_uuid();
  s2 uuid := gen_random_uuid();
  cnt integer;
begin
  insert into auth.users(id) values (u1), (u2);
  insert into auth.sessions(id, user_id) values (s1, u1), (s2, u2);
  perform set_config('role', 'authenticated', true);
  perform set_config('focus.user_id', u1::text, true);
  perform set_config('focus.session_id', s1::text, true);
  insert into public.reading_highlights(id, material_id, page_id, anchor_start, anchor_end, quote, color, style)
  values ('hl-1', 'mat-1', 'p-1', 0, 12, 'Hello reader', '#fde68a', 'background');

  perform set_config('focus.user_id', u2::text, true);
  perform set_config('focus.session_id', s2::text, true);
  select count(*) into cnt from public.reading_highlights;
  if cnt <> 0 then raise exception 'RLS leaked reading_highlights'; end if;
end $$;
rollback;
