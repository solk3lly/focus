begin;

create or replace function ruang_private.remove_retired_odd_roadmap(document jsonb)
returns jsonb
language sql immutable security invoker set search_path = '' as $$
  select jsonb_set(
    jsonb_set($1, '{collections}', coalesce((
      select jsonb_agg(entry order by position)
      from jsonb_array_elements($1->'collections') with ordinality as items(entry, position)
      where not (entry @> '{"kind":"catalog","catalogId":"utbk"}')
    ), '[]'::jsonb)),
    '{roadmaps}', coalesce((
      select jsonb_agg(entry order by position)
      from jsonb_array_elements($1->'roadmaps') with ordinality as items(entry, position)
      where not (entry @> '{"kind":"catalog","catalogId":"utbk"}')
    ), '[]'::jsonb)
  );
$$;
revoke all on function ruang_private.remove_retired_odd_roadmap(jsonb) from public, anon, authenticated;

-- Clean existing documents and reject stale-client reintroduction at the write boundary.
create or replace function ruang_private.clean_odd_roadmap_write()
returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.data @> '{"collections":[{"kind":"catalog","catalogId":"utbk"}]}'
     or new.data @> '{"roadmaps":[{"kind":"catalog","catalogId":"utbk"}]}' then
    new.data := ruang_private.remove_retired_odd_roadmap(new.data);
  end if;
  return new;
end;
$$;
revoke all on function ruang_private.clean_odd_roadmap_write() from public, anon, authenticated;

drop trigger if exists clean_odd_roadmap_write on public.odd_library_workspaces;
create trigger clean_odd_roadmap_write before insert or update of data on public.odd_library_workspaces
  for each row execute function ruang_private.clean_odd_roadmap_write();

update public.odd_library_workspaces
set data = ruang_private.remove_retired_odd_roadmap(data), revision = revision + 1, updated_at = now()
where data @> '{"collections":[{"kind":"catalog","catalogId":"utbk"}]}'
   or data @> '{"roadmaps":[{"kind":"catalog","catalogId":"utbk"}]}';

commit;
