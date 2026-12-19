-- Minimal identity contract for the shared Focus and Odd Subject migrations.
create schema auth;
revoke all on schema auth from public;
grant usage on schema auth to authenticated, focus_app;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  password_hash text,
  created_at timestamptz not null default now(),
  check ((email is null) = (password_hash is null))
);
create table auth.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  token_hash bytea unique,
  not_after timestamptz not null default now() + interval '7 days'
);
create index session_expiry on auth.sessions(not_after);
grant select, insert on auth.users to focus_app;
grant select, insert, delete on auth.sessions to focus_app;

create function auth.jwt() returns jsonb language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select (auth.jwt()->>'sub')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select auth.jwt()->>'role'
$$;
