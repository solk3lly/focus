alter table public.user_settings
  add column if not exists day_start_hour integer not null default 5 check (day_start_hour between 0 and 12);

create table if not exists public.streak_freezes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null,
  month_key text not null check (month_key ~ '^\d{4}-\d{2}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, date)
);
alter table public.streak_freezes enable row level security;
revoke all on public.streak_freezes from public, anon, authenticated;
grant select, insert, delete on public.streak_freezes to authenticated;
drop policy if exists streak_freezes_owner on public.streak_freezes;
create policy streak_freezes_owner on public.streak_freezes
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
drop policy if exists live_members_only on public.streak_freezes;
create policy live_members_only on public.streak_freezes as restrictive
  for all to authenticated
  using (user_id = (select public.focus_member_id()))
  with check (user_id = (select public.focus_member_id()));

create or replace function public.focus_split_at(parts jsonb, zone text, start_hour integer)
returns table(day date, seconds double precision) language plpgsql stable rows 2 set search_path = '' as $$
declare safe_hour integer := greatest(0, least(12, coalesce(start_hour, 5)));
begin
  return query with pieces as (
    select (value->>0)::bigint a, (value->>1)::bigint b from jsonb_array_elements(parts)
  ), dates as (
    select a, b,
      (timezone(zone, to_timestamp(a / 1000.0)) - make_interval(hours => safe_hour))::date d0,
      (timezone(zone, to_timestamp((b - 1) / 1000.0)) - make_interval(hours => safe_hour))::date d1
    from pieces
  ), bounds as (
    select a, b, d0 + i d,
      extract(epoch from timezone(zone, (d0 + i) + make_time(safe_hour, 0, 0))) * 1000 lo,
      extract(epoch from timezone(zone, (d0 + i + 1) + make_time(safe_hour, 0, 0))) * 1000 hi
    from dates cross join lateral generate_series(0, d1 - d0) i
  )
  select d, (sum(greatest(0, least(b, hi) - greatest(a, lo))) / 1000)::double precision
  from bounds group by d;
end;
$$;

-- Keep legacy 2-arg signature unambiguous as a wrapper.
create or replace function public.focus_split(parts jsonb, zone text)
returns table(day date, seconds double precision) language sql stable rows 2 set search_path = '' as $$
  select day, seconds from public.focus_split_at(parts, zone, 5);
$$;

create or replace function public.focus_rebuild_at(uid uuid, zone text, start_hour integer) returns void
language plpgsql set search_path = '' as $$
declare safe_hour integer := greatest(0, least(12, coalesce(start_hour, 5)));
begin
  delete from public.focus_parts where user_id = uid;
  insert into public.focus_parts
  select uid, p.day, 'study', s.id, s.subject_id, s.subject_name, p.seconds
    from public.study_sessions s cross join lateral public.focus_split_at(s.segments, zone, safe_hour) p
    where s.user_id = uid and s.kind <> 'legacy'
  union all
  select uid, s.date::date, 'legacy', s.id, s.subject_id, s.subject_name, s.duration_seconds
    from public.study_sessions s where s.user_id = uid and s.kind = 'legacy' and s.duration_seconds > 0
  union all
  select uid, p.day, 'break', b.id, null, null, p.seconds
    from public.breaks b cross join lateral public.focus_split_at(b.segments, zone, safe_hour) p
    where b.user_id = uid;
end $$;

create or replace function public.focus_rebuild(uid uuid, zone text) returns void
language sql set search_path = '' as $$
  select public.focus_rebuild_at(uid, zone, 5);
$$;

revoke all on function public.focus_rebuild(uuid, text), public.focus_rebuild_at(uuid, text, integer)
  from public, anon, authenticated;
revoke all on function public.focus_split(jsonb, text), public.focus_split_at(jsonb, text, integer)
  from public, anon;
grant execute on function public.focus_split(jsonb, text), public.focus_split_at(jsonb, text, integer)
  to authenticated;

create or replace function public.focus_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := coalesce(new.user_id, old.user_id);
  zone text;
  start_hour integer;
begin
  if tg_op = 'UPDATE' and new.user_id <> old.user_id then
    raise exception 'Owner changes are unsupported';
  end if;
  if tg_op = 'DELETE' and not exists(select 1 from auth.users where id = uid) then return null; end if;
  insert into public.focus_revisions values (uid, 1)
    on conflict (user_id) do update set revision = public.focus_revisions.revision + 1;
  if tg_table_name not in ('study_sessions', 'breaks', 'user_settings') then return null; end if;
  select coalesce(us.time_zone, 'Asia/Singapore'), coalesce(us.day_start_hour, 5)
    into zone, start_hour
    from public.user_settings us where us.user_id = uid;
  zone := coalesce(zone, 'Asia/Singapore');
  start_hour := coalesce(start_hour, 5);
  if tg_table_name = 'user_settings' then
    if coalesce(old.time_zone, 'Asia/Singapore') <> zone
      or coalesce(old.day_start_hour, 5) <> start_hour then
      perform public.focus_rebuild_at(uid, zone, start_hour);
    end if;
    return null;
  end if;
  if tg_op <> 'INSERT' then
    delete from public.focus_parts where user_id = uid and item = old.id
      and source = case when tg_table_name = 'breaks' then 'break' when old.kind = 'legacy' then 'legacy' else 'study' end;
  end if;
  if tg_op <> 'DELETE' then
    if tg_table_name = 'breaks' then
      insert into public.focus_parts
      select uid, p.day, 'break', new.id, null, null, p.seconds
        from public.focus_split_at(new.segments, zone, start_hour) p;
    elsif new.kind = 'legacy' and new.duration_seconds > 0 then
      insert into public.focus_parts values (uid, new.date::date, 'legacy', new.id, new.subject_id, new.subject_name, new.duration_seconds);
    elsif new.kind <> 'legacy' then
      insert into public.focus_parts
      select uid, p.day, 'study', new.id, new.subject_id, new.subject_name, p.seconds
        from public.focus_split_at(new.segments, zone, start_hour) p;
    end if;
  end if;
  return null;
end $$;
