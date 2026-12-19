-- Migration: per-user IANA time_zone in user_settings and active_timer table guarantee
alter table public.user_settings
  add column if not exists time_zone text not null default 'Asia/Singapore';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'user_settings_time_zone_len_chk'
  ) then
    alter table public.user_settings
      add constraint user_settings_time_zone_len_chk
      check (char_length(trim(time_zone)) between 1 and 64);
  end if;
end $$;

create table if not exists public.active_timer (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  draft jsonb,
  updated_at timestamptz not null default now()
);

alter table public.active_timer enable row level security;
drop policy if exists active_timer_owner_all on public.active_timer;
create policy active_timer_owner_all
  on public.active_timer
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create or replace function public.enforce_timer_session_cap()
returns trigger
language plpgsql
as $$
declare
  total_ms bigint := 0;
  seg jsonb;
begin
  if new.kind = 'timer' and new.segments is not null and jsonb_typeof(new.segments) = 'array' then
    for seg in select * from jsonb_array_elements(new.segments) loop
      total_ms := total_ms + greatest(0, (seg->>1)::bigint - (seg->>0)::bigint);
    end loop;
    if total_ms > 43200000 then
      raise exception 'Timer study session cannot exceed 12 hours.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists study_sessions_timer_cap on public.study_sessions;
create trigger study_sessions_timer_cap
  before insert or update on public.study_sessions
  for each row execute function public.enforce_timer_session_cap();
