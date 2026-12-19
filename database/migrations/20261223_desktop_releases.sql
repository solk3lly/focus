begin;
create table public.desktop_releases (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  version text not null check (length(version) between 1 and 128),
  seen_at timestamptz not null default now(),
  primary key (user_id,version)
);
alter table public.desktop_releases enable row level security;
revoke all on public.desktop_releases from public, anon, authenticated;
grant select, insert on public.desktop_releases to authenticated;
create policy desktop_releases_member on public.desktop_releases for all to authenticated
  using (user_id = (select public.focus_member_id()))
  with check (user_id = (select public.focus_member_id()));
commit;
