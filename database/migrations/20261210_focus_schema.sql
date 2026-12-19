-- Baseline schema for Focus-Web.
-- Every table is strictly isolated per authenticated user via Row-Level Security (auth.uid() = user_id).

-- 1. Subjects
create table if not exists public.subjects (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  name text not null check (char_length(trim(name)) between 1 and 100),
  color text not null check (color in ('ungu', 'biru', 'hijau', 'jingga', 'merah', 'teal', 'kuning', 'merah-muda')),
  archived boolean not null default false,
  pinned boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 2. Study sessions
create table if not exists public.study_sessions (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  subject_id text not null,
  subject_name text,
  kind text not null check (kind in ('timer', 'manual', 'legacy')),
  date text,
  start_time text,
  duration_seconds double precision,
  segments jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 3. Breaks
create table if not exists public.breaks (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  kind text not null check (kind in ('rest', 'manual')),
  segments jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 4. Study plan tasks
create table if not exists public.tasks (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  subject_id text,
  subject_name text,
  title text not null check (char_length(trim(title)) between 1 and 160),
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  status text not null default 'todo' check (status in ('todo', 'half', 'done')),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 5. D-Day targets
create table if not exists public.ddays (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  title text not null check (char_length(trim(title)) between 1 and 100),
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 6. Day offs
create table if not exists public.day_offs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  primary key (user_id, date)
);

-- 7. Mastery map syllabus nodes
create table if not exists public.syllabus_nodes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  subject_id text not null,
  subject_name text,
  parent_id text,
  title text not null check (char_length(trim(title)) between 1 and 140),
  stage text not null default 'untouched' check (stage in ('untouched', 'learning', 'practiced', 'mastered')),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 8. Focus arcs (seasons)
create table if not exists public.focus_arcs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  name text not null check (char_length(trim(name)) between 1 and 80),
  start_date text not null check (start_date ~ '^\d{4}-\d{2}-\d{2}$'),
  end_date text check (end_date is null or (end_date ~ '^\d{4}-\d{2}-\d{2}$' and end_date >= start_date)),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 9. Practice attempts / results
create table if not exists public.practice_attempts (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  date text check (date is null or date ~ '^\d{4}-\d{2}-\d{2}$'),
  title text not null,
  source text,
  verification text not null check (verification in ('photo', 'source', 'manual')),
  duration_seconds integer,
  duration_approximate boolean not null default false,
  provenance jsonb,
  results jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 10. Practice volume summaries
create table if not exists public.practice_volumes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  source text not null,
  start_date text,
  end_date text,
  categories jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 11. Legacy daily study summaries
create table if not exists public.study_days (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  duration_seconds double precision not null check (duration_seconds >= 0),
  subjects jsonb not null default '[]'::jsonb,
  primary key (user_id, date)
);

-- 12. User settings
create table if not exists public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  daily_goal_minutes integer not null default 240 check (daily_goal_minutes between 15 and 1440),
  streak_min_minutes integer not null default 60 check (streak_min_minutes between 5 and 720),
  time_zone text not null default 'Asia/Singapore' check (char_length(trim(time_zone)) between 1 and 64),
  updated_at timestamptz not null default now()
);

-- 13. Active timer draft (cross-device live timer sync + 60-65 min checkpoints)
create table if not exists public.active_timer (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  draft jsonb,
  updated_at timestamptz not null default now()
);

-- Indexes
create unique index if not exists subjects_user_name_uniq on public.subjects (user_id, lower(name));
create index if not exists subjects_user_order_idx on public.subjects (user_id, sort_order);
create index if not exists study_sessions_user_subject_idx on public.study_sessions (user_id, subject_id);
create index if not exists tasks_user_date_idx on public.tasks (user_id, date);
create index if not exists syllabus_nodes_user_subject_idx on public.syllabus_nodes (user_id, subject_id);
create index if not exists practice_attempts_user_date_idx on public.practice_attempts (user_id, date);

-- Server-side defense-in-depth: cap timer study_sessions at 12 hours (43,200,000 ms)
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

-- Row-Level Security (strict single-owner isolation via auth.uid())
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'subjects', 'study_sessions', 'breaks', 'tasks', 'ddays', 'day_offs',
    'syllabus_nodes', 'focus_arcs', 'practice_attempts', 'practice_volumes',
    'study_days', 'user_settings', 'active_timer'
  ] loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('revoke all on table public.%I from anon', tbl);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', tbl);
    execute format('drop policy if exists %I on public.%I', tbl || '_owner_all', tbl);
    execute format(
      'create policy %I on public.%I for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)',
      tbl || '_owner_all',
      tbl
    );
  end loop;
end $$;
