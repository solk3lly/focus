-- Node sets both IDs from the HttpOnly cookie lookup inside each transaction.
-- Recheck session ownership and expiration in the existing restrictive policies.
begin;
create or replace function auth.uid() returns uuid language sql stable set search_path='' as $$
  select nullif(current_setting('focus.user_id',true),'')::uuid
$$;
create or replace function auth.role() returns text language sql stable set search_path='' as $$
  select current_setting('role')
$$;
create or replace function public.focus_member_id() returns uuid
language sql stable security definer set search_path='' as $$
  select s.user_id from auth.sessions s
  where s.id = nullif(current_setting('focus.session_id',true),'')::uuid
    and s.user_id = auth.uid() and s.not_after > now()
$$;
drop function auth.jwt();
commit;
