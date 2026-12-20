create table if not exists public.reading_highlights (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(btrim(id)) between 1 and 120),
  material_id text not null check (length(btrim(material_id)) between 1 and 180),
  page_id text not null check (length(btrim(page_id)) between 1 and 120),
  anchor_start integer not null check (anchor_start >= 0),
  anchor_end integer not null check (anchor_end >= anchor_start),
  quote text not null check (length(quote) <= 2000),
  color text not null default '#fde68a' check (color ~ '^#[0-9a-fA-F]{6}$'),
  style text not null default 'background' check (style in ('background', 'underline', 'border')),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists reading_highlights_user_material_idx
  on public.reading_highlights (user_id, material_id, page_id);
alter table public.reading_highlights enable row level security;
revoke all on public.reading_highlights from public, anon, authenticated;
grant select, insert, update, delete on public.reading_highlights to authenticated;
drop policy if exists reading_highlights_owner on public.reading_highlights;
create policy reading_highlights_owner on public.reading_highlights
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
drop policy if exists live_members_only on public.reading_highlights;
create policy live_members_only on public.reading_highlights as restrictive
  for all to authenticated
  using (user_id = (select public.focus_member_id()))
  with check (user_id = (select public.focus_member_id()));
