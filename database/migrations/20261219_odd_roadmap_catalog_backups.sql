begin;

create schema if not exists focus_backups;
revoke all on schema focus_backups from public, anon, authenticated;

create table if not exists focus_backups.odd_roadmap_catalog (
  sha256 text primary key check (sha256 ~ '^[0-9a-f]{64}$'),
  catalog_json text not null,
  created_at timestamptz not null default now(),
  constraint roadmap_backup_is_array check (jsonb_typeof(catalog_json::jsonb) = 'array'),
  constraint roadmap_backup_has_checksum check (
    sha256 = encode(pg_catalog.sha256(convert_to(catalog_json,'UTF8')), 'hex')
  )
);

alter table focus_backups.odd_roadmap_catalog enable row level security;
revoke all on table focus_backups.odd_roadmap_catalog from public, anon, authenticated;

commit;
