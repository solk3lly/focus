#!/usr/bin/env bash
# Isolated Linux test only. Run from the repository root with a freshly built Rust test binary.
set -euo pipefail
umask 077
TESTBIN=$(realpath "${1:?Pass the Focus Rust test binary}")
export TESTBIN
test -x "$TESTBIN"
P=${FOCUS_PG_BIN:-"$HOME/.local/share/focus-web/runtime/usr/lib/postgresql/18/bin"}
test -x "$P/initdb"
sandbox=$(mktemp -d "${TMPDIR:-/tmp}/focus-check.XXXXXXXX")
export HOME="$sandbox"
export PGHOST="$HOME/.local/share/focus-web" PGPORT=55482 XDG_RUNTIME_DIR="$HOME/run" XDG_DATA_HOME="$HOME/.local/share" XDG_CONFIG_HOME="$HOME/.config" XDG_CACHE_HOME="$HOME/.cache"
unset PGDATABASE PGUSER PGHOSTADDR PGSERVICE PGSERVICEFILE PGPASSFILE PGPASSWORD PGOPTIONS GNOME_KEYRING_CONTROL GNOME_KEYRING_PID
mkdir -p "$PGHOST" "$XDG_RUNTIME_DIR" "$XDG_CONFIG_HOME"
"$P/initdb" -D "$PGHOST/data" --encoding=UTF8 --locale=C.UTF-8 --auth-local=peer --auth-host=reject > "$HOME/initdb"
printf "listen_addresses = ''\nport=55482\nunix_socket_directories = '%s'\nunix_socket_permissions = 0700\n" "$PGHOST" >> "$PGHOST/data/postgresql.conf"
printf "focus_map %s focus_owner\nfocus_map %s focus_app\n" "$(id -un)" "$(id -un)" > "$PGHOST/data/pg_ident.conf"
printf "local all %s peer\nlocal all focus_owner,focus_app peer map=focus_map\n" "$(id -un)" > "$PGHOST/data/pg_hba.conf"
"$P/pg_ctl" -D "$PGHOST/data" -l "$PGHOST/log" start
cleanup_test_cluster(){
  "$P/pg_ctl" -D "$PGHOST/data" stop -m fast && rm -rf -- "$sandbox"
}
trap cleanup_test_cluster EXIT
psql -X -v ON_ERROR_STOP=1 -d postgres -f ops/local/roles.sql -c 'create database focus_web_check owner focus_owner' -c 'revoke all on database focus_web_check from public' -c 'grant connect on database focus_web_check to focus_app'
"$TESTBIN" --ignored --exact database::migration_recovers_atomically
dbus-run-session -- bash -ec 'head -c 32 /dev/urandom | base64 | tr -d "\n" | gnome-keyring-daemon --unlock --components=secrets >/dev/null; gnome-keyring-daemon --start --components=secrets >/dev/null; "$TESTBIN" --ignored --exact checks::desktop_account_flow'
psql -X -v ON_ERROR_STOP=1 -d postgres -c 'create database focus_web_check_restore owner focus_owner'
for db in focus_web_check focus_web_check_restore; do
  test "$(psql -XAt -d "$db" -c "select current_database()||':'||current_setting('data_directory')")" = "$db:$PGHOST/data"
done
pg_dump -Fc -U focus_owner -d focus_web_check -f "$HOME/fixture.dump"
pg_restore --list "$HOME/fixture.dump" > "$HOME/fixture.contents"
pg_restore --exit-on-error --single-transaction -d focus_web_check_restore "$HOME/fixture.dump"
for db in focus_web_check focus_web_check_restore; do
 psql -XAt -v ON_ERROR_STOP=1 -d "$db" > "$HOME/$db.out" <<'SQL'
select 'accounts',count(*) from auth.users;
select 'linked',u.id,s.id from auth.users u
 join public.study_sessions s on s.user_id=u.id
 join public.odd_library_workspaces w on w.user_id=u.id
 join public.reading_positions r on r.user_id=u.id
 where s.topic_id='sets' and r.material_id='sets'
 and w.data->>'ownerId'=u.id::text order by u.id,s.id;
select 'migration',name,checksum from focus_admin.migrations order by name;
select id,topic_id,segments from public.study_sessions order by id;
select data->'topics',data->'mastery' from public.odd_library_workspaces;
select sum(seconds) from public.focus_parts;
select material_id,page_id,anchor_id,offset_fraction from public.reading_positions;
SQL
done
cmp "$HOME/focus_web_check.out" "$HOME/focus_web_check_restore.out"
grep -qx 'accounts|1' "$HOME/focus_web_check.out"
grep -q '^linked|.*|session$' "$HOME/focus_web_check.out"
grep -q '^session|sets|' "$HOME/focus_web_check.out"
grep -q practicing "$HOME/focus_web_check.out"
grep -q '^60$' "$HOME/focus_web_check.out"
grep -q '^sets|p1||0.5$' "$HOME/focus_web_check.out"
grep -vE '^(migration|linked)\|' "$HOME/focus_web_check.out"
echo "Account, session, topic, mastery, duration, Reader position and migration ledger match."
