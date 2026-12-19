-- Shared books are static assets. This table holds one latest location per user/material.
begin;
create schema if not exists reading_private;
revoke all on schema reading_private from public,anon;
grant usage on schema reading_private to authenticated;
create table if not exists public.reading_positions (
 user_id uuid not null references auth.users(id) on delete cascade,
 material_id varchar(100) not null,
 content_version varchar(100) not null,
 page_id varchar(100) not null,
 anchor_id varchar(100) not null default '',
 offset_fraction double precision not null check(offset_fraction between 0 and 1),
 client_updated_at bigint not null check(client_updated_at>=0),
 revision bigint not null default 1 check(revision>0),
 updated_at timestamptz not null default now(),
 primary key(user_id,material_id)
);
alter table public.reading_positions enable row level security;
drop policy if exists "Read own reading position" on public.reading_positions;
create policy "Read own reading position" on public.reading_positions for select to authenticated using((select auth.uid())=user_id);
revoke all on public.reading_positions from public,anon,authenticated;
grant select on public.reading_positions to authenticated;

create or replace function reading_private.save_position(p_position jsonb,p_expected_revision bigint,p_expected_user_id uuid)
returns bigint language plpgsql security definer set search_path='' as $$
declare caller uuid:=auth.uid(); next_revision bigint; k text;
begin
 if caller is null then raise exception 'AUTH_REQUIRED'; end if;
 if caller is distinct from p_expected_user_id then raise exception 'ACCOUNT_CHANGED'; end if;
 if p_position is null or jsonb_typeof(p_position)<>'object' or octet_length(p_position::text)>1536 then raise exception 'INVALID_POSITION'; end if;
 if (select count(*) from jsonb_object_keys(p_position))<>6 or exists(select from jsonb_object_keys(p_position) x where x not in ('materialId','contentVersion','pageId','anchorId','offset','clientUpdatedAt')) then raise exception 'INVALID_POSITION'; end if;
 foreach k in array array['materialId','contentVersion','pageId'] loop
  if jsonb_typeof(p_position->k)<>'string' or coalesce(p_position->>k,'') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$' then raise exception 'INVALID_POSITION'; end if;
 end loop;
 if jsonb_typeof(p_position->'anchorId')<>'string' or coalesce(p_position->>'anchorId','') !~ '^([A-Za-z0-9][A-Za-z0-9_-]{0,99})?$' then raise exception 'INVALID_POSITION'; end if;
 if jsonb_typeof(p_position->'offset')<>'number' or (p_position->>'offset')::numeric not between 0 and 1 then raise exception 'INVALID_POSITION'; end if;
 if jsonb_typeof(p_position->'clientUpdatedAt')<>'number' or (p_position->>'clientUpdatedAt')::numeric<>trunc((p_position->>'clientUpdatedAt')::numeric) or (p_position->>'clientUpdatedAt')::numeric not between 0 and 9007199254740991 then raise exception 'INVALID_POSITION'; end if;
 if p_expected_revision is null or p_expected_revision not between 0 and 9007199254740990 then raise exception 'INVALID_POSITION'; end if;
 -- Serialize new-material capacity checks without storing scroll events or snapshots.
 perform pg_advisory_xact_lock(hashtextextended(caller::text,1));
 if p_expected_revision=0 then
  if (select count(*) from public.reading_positions where user_id=caller)>=512 then raise exception 'POSITION_CAPACITY'; end if;
  insert into public.reading_positions(user_id,material_id,content_version,page_id,anchor_id,offset_fraction,client_updated_at)
  values(caller,p_position->>'materialId',p_position->>'contentVersion',p_position->>'pageId',p_position->>'anchorId',(p_position->>'offset')::double precision,(p_position->>'clientUpdatedAt')::bigint)
  on conflict(user_id,material_id) do nothing returning revision into next_revision;
 else
  update public.reading_positions set content_version=p_position->>'contentVersion',page_id=p_position->>'pageId',anchor_id=p_position->>'anchorId',offset_fraction=(p_position->>'offset')::double precision,client_updated_at=(p_position->>'clientUpdatedAt')::bigint,revision=revision+1,updated_at=now()
  where user_id=caller and material_id=p_position->>'materialId' and revision=p_expected_revision returning revision into next_revision;
 end if;
 if next_revision is null then raise exception 'POSITION_CONFLICT'; end if;
 return next_revision;
end;
$$;
revoke all on function reading_private.save_position(jsonb,bigint,uuid) from public,anon;
grant execute on function reading_private.save_position(jsonb,bigint,uuid) to authenticated;
create or replace function public.save_reading_position(p_position jsonb,p_expected_revision bigint,p_expected_user_id uuid)
returns bigint language sql security invoker set search_path='' as $$
 select reading_private.save_position(p_position,p_expected_revision,p_expected_user_id);
$$;
revoke all on function public.save_reading_position(jsonb,bigint,uuid) from public,anon;
grant execute on function public.save_reading_position(jsonb,bigint,uuid) to authenticated;
commit;
