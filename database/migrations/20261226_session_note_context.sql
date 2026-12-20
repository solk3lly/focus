-- Expand study_sessions.context limit to accommodate optional session note (<= 1000 chars).
do $$
declare cname text;
begin
  select conname into cname from pg_constraint
    where conrelid = 'public.study_sessions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%context%'
    limit 1;
  if cname is not null then
    execute format('alter table public.study_sessions drop constraint %I', cname);
  end if;
end $$;
alter table public.study_sessions add constraint study_sessions_context_check
  check (jsonb_typeof(context) = 'object' and octet_length(context::text) <= 8192);
