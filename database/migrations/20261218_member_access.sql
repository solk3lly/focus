-- PostgREST verifies the access token. Also require a live session owned by that user.
create or replace function public.focus_member_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select s.user_id from auth.sessions as s
  where s.id = (auth.jwt() ->> 'session_id')::uuid
    and s.user_id = auth.uid()
    and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is false
    and (s.not_after is null or s.not_after > now())
$$;
revoke all on function public.focus_member_id() from public, anon;
grant execute on function public.focus_member_id() to authenticated;

-- Focus maintains split-day rows transactionally for each session (and break).
-- Aggregate study parts only and never copy the history into the library.
create index if not exists focus_by_topic on public.study_sessions(user_id, topic_id) where topic_id is not null;
create or replace function public.focus_topic_seconds() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_object_agg(t.topic_id, t.seconds), '{}'::jsonb)
  from (
    select s.topic_id, sum(p.seconds) as seconds
    from public.study_sessions s
    join public.focus_parts p on p.user_id=s.user_id and p.item=s.id and p.source='study'
    where s.user_id=(select public.focus_member_id()) and s.topic_id is not null
    group by s.topic_id
  ) t
$$;
revoke all on function public.focus_topic_seconds() from public, anon;
grant execute on function public.focus_topic_seconds() to authenticated;

-- The browser also talks to PostgREST directly. A revoked session must no
-- longer satisfy the existing per-owner policies, even before JWT expiry.
do $$
declare tbl text;
begin
  foreach tbl in array array[
    'subjects','study_sessions','breaks','tasks','ddays','day_offs','syllabus_nodes',
    'focus_arcs','practice_attempts','practice_volumes','study_days','user_settings',
    'active_timer','focus_revisions','focus_parts','focus_daily_totals',
    'ruang_workspaces','odd_library_workspaces','reading_positions'
  ] loop
    execute format('drop policy if exists live_members_only on public.%I',tbl);
    execute format('create policy live_members_only on public.%I as restrictive for all to authenticated
      using (user_id=(select public.focus_member_id()))
      with check (user_id=(select public.focus_member_id()))',tbl);
  end loop;
end $$;

-- These three documents use definer writes with revision checks, bypassing RLS.
create or replace function ruang_private.require_live_member() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if auth.role()='authenticated' and public.focus_member_id() is distinct from new.user_id then
    raise exception 'AUTH_REQUIRED' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function ruang_private.require_live_member() from public,anon,authenticated;
do $$
declare tbl text;
begin
  foreach tbl in array array['ruang_workspaces','odd_library_workspaces','reading_positions'] loop
    execute format('drop trigger if exists check_live_member on public.%I',tbl);
    execute format('create trigger check_live_member before insert or update on public.%I
      for each row execute function ruang_private.require_live_member()',tbl);
  end loop;
end $$;
