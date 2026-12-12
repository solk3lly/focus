# Ten-year history performance

## What changed

The app requests the current view and preserves the full reader for compatible backends. Timer requests one study day, the latest session, mastery percentages, streak, planning data and timer state. Calendar requests the selected day plus month totals and task dates. Stats gets daily values, period-specific distinct session counts and subject totals. Progress filters before selecting up to 50 rows with an exact count. Arc management and capsule detail are fetched on demand. The displayed capsule model can be reused for SVG export.

The full reader follows [PostgREST pagination](https://docs.postgrest.org/en/stable/references/api/pagination_count.html) using the returned row count and checks offsets, duplicates and totals. A response that advertises more records cannot end the loop early. A missing workspace RPC falls back to this reader. Reload after applying the migration. A transient RPC error is reported rather than silently substituting incomplete data.

Study days begin at local 05:00. The daily table keeps timed study, imported sessions and breaks separate. An imported daily total supersedes only the matching imported sessions. A session crossing 05:00 contributes to both days and counts once in a range containing both. Edits recalculate old and new days. Time zone changes rebuild timed contributions for that user. Changing the goal does not rewrite intervals.

The client reuses indexes only on copy-on-write paths. Call `indexStudyData(data)` without a previous index for mutable data. In-memory revision reuse requires the same owner and requested view, date, zone and filters. Updating the active timer leaves the history revision alone. The five-second heartbeat writes a small keyed record, preserving the offline queue and completion claims in the existing draft.

## Supabase rollout

1. Back up the database and rehearse the [fourth migration](../supabase/migrations/20261213_workspace.sql) on a copy with the first three migrations installed. Verify extension availability and account policies. The local verification used PostgreSQL 17 with [btree_gist](https://www.postgresql.org/docs/17/btree-gist.html) and per-owner [range exclusion](https://www.postgresql.org/docs/17/rangetypes.html). Each paused gap stays available. Existing malformed, over-limit or overlapping intervals can abort the migration. Resolve source conflicts before retrying. Do not delete historical data automatically.
2. Allow a maintenance window for constraint validation, index creation and backfill. The script runs in a transaction. Verify the number of distinct owners and study days, known cross-day sessions, breaks and imported days against the existing reader. The new API functions run with caller permissions. RLS limits the derived tables to their owner. Only maintenance triggers write the derived data. See [Supabase functions](https://supabase.com/docs/guides/database/functions) and [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security).
3. In a disposable test database with a Supabase-compatible auth schema, run `psql -X -v ON_ERROR_STOP=1 -f tests/workspace.sql` as the test database owner. The script creates two synthetic users inside a rolled-back transaction. Use only a test database. Verify the SQL, API schema cache and accounts separately before deploying the application.
4. Verify one data RPC after sign-in, an unchanged response when returning after one minute, and a changed response after a write on another device. Check navigation while a save is in flight. Check a pause gap, a real overlap and an exact retry. Compare monthly, weekly and arc totals, then confirm that changing the study zone reassigns dates. Check the latest app with older clients before a mixed-version rollout.
5. For application rollback, restore the prior client and retain the original tables. The new constraints still apply to writes from older clients. If the migration itself fails, PostgreSQL rolls back the transaction. For a database rollback after a successful migration, rehearse a restore on a separate database and reconcile any subsequent writes before switching. No automatic destructive down migration is included.

## Optional local store

On Node 22.12 use `node --experimental-sqlite server.mjs` with `STUDY_SQLITE_PATH=.focus/history.sqlite`. The built-in module loaded without a flag on Node 22.22.1 in these tests and printed an experimental warning. See the [Node 22.12 SQLite reference](https://nodejs.org/download/release/v22.12.0/docs/api/sqlite.html). No npm dependencies are required. Leave Supabase, GitHub and JSON store settings unset when selecting this backend.

Use a private directory. Each transaction checks the persisted version, serializes writes and updates changed rows. The fast path handles individual task changes. Other mutations still take an isolated copy. The server holds an in-memory snapshot and builds the day index on first use. SQLite stores collections by position, so removing a row may rewrite following positions. Timer and Calendar requests opt into smaller responses. Legacy HTTP clients can still request full snapshots. JSON and GitHub retain their existing persistence models.

To return to JSON, stop the server and restore its original configuration. Keep both files until changes are reconciled. There is no automatic conversion between the two stores. GitHub reads check the [Blob truncation flag](https://github.com/octokit/graphql-schema/blob/main/schema.graphql) and retrieve the raw file at the same commit when needed.

## Verification on synthetic data

The fixture spans 12 December 2016 through 11 December 2026, with 25,048 study sessions, 18,786 breaks, 12,524 tasks, 6,262 attempts, 360 topics and 41 arcs. A clean PostgreSQL backfill produced 43,834 session and break contributions and 3,131 daily rows. Timer, Calendar, weekly and full-arc Stats, Progress, arc summaries and weekly/monthly capsule exports matched the full reader. Concurrent overlapping inserts on two connections left one accepted session. Account isolation, retries, edits, deletion, DST boundaries and a 3,652-day streak were checked separately.

The following measurements are ratios of the old and new times over 50 alternating pairs after warm-up. Times are milliseconds. JavaScript measurements exclude database, network, browser layout and paint. The Timer client measurement uses pre-encoded full responses and the actual local SQL projection. The other JavaScript comparisons use prepared indexes. The local HTTP comparison includes persistence, loopback transfer, parsing, indexing and HTML generation, with equivalent output on each pair.

| Operation | Old median | New median | Median speedup | Old p95 | New p95 | p95 speedup |
|---|---:|---:|---:|---:|---:|---:|
| Timer client, full REST vs projected RPC | 283.55 | 1.08 | 263× | 367.49 | 2.72 | 135× |
| Progress, prepared order and reusable mastery | 85.05 | 0.78 | 109× | 96.19 | 1.54 | 62× |
| Pin through Timer HTML, after save | 118.00 | 0.61 | 194× | 220.54 | 1.16 | 191× |
| All 41 arc summaries, prepared index | 18.07 | 0.15 | 119× | 28.28 | 0.35 | 81× |
| SVG from an already open decade capsule | 103.37 | 0.059 | 1,763× | 156.47 | 0.139 | 1,126× |
| Local task write through Calendar, JSON vs SQLite | 1,915.84 | 18.26 | 105× | 2,919.26 | 29.39 | 99× |
| Local Timer read after write, JSON vs SQLite | 1,972.15 | 7.93 | 249× | 2,332.47 | 14.36 | 162× |

On an initial Progress render with the general index ready, ordering and generating the first page locally took 9.36 ms median and 17.85 ms p95. The pre-encoded SQL page took 3.98 ms median and 7.03 ms p95 to decode, index and render. These are separate measurements from warm reuse. The 50× target has not been established for first-page rendering, database execution, hosted Supabase or the application as a whole.

Timer data went from 74 simulated REST requests and 12,483,244 raw bytes to one RPC with 12,237 raw bytes, 3,095 bytes when gzipped locally. An unchanged response was 100 raw bytes with no active draft. PostgreSQL 17.12 execution times below include conversion to text and exclude HTTP. These are 50 calls after one warm-up per view under the authenticated role with an emulated auth.uid() and one synthetic history.

| Query | Median ms | p95 ms |
|---|---:|---:|
| Timer | 5.08 | 9.14 |
| Resume | 0.26 | 0.78 |
| Calendar | 3.87 | 8.01 |
| Progress | 19.03 | 28.04 |
| Weekly Stats | 30.13 | 49.10 |
| Decade Stats | 232.72 | 349.51 |

Remaining costs include exact counts and offset paging for deep Progress history, the full syllabus on Progress, distinct sessions and category totals over long periods, and original segments for hourly analysis on large capsules. The queue still sends separate commands with individual acknowledgements. The app falls back to full data for a non-default detected zone with existing timed history until a time zone is saved. No production database or user data was accessed. PostgREST transport, hosted latency, large accounts with multiple simultaneous devices and low-end browser performance remain unverified.

### Test coverage and manual checks

- 193 Node tests passed using `node --test --test-skip-pattern='static builder|buildStatic' tests/*.test.mjs`. Two build-dependent tests were excluded. The SQL tests passed after a clean installation of all migrations on the seeded database. Syntax checks passed for all changed JavaScript modules.
- Semantic UI checks used agent-browser on local JSON and SQLite fixtures. Progress displayed 50 of 6,262 records, paging preserved date order, and folding a chapter kept the history rows in place. February 2020 filtering was exercised with a programmatic change event after native month-field automation did not set a value. The Calendar task status survived navigation and reload. Stats opened the decade capsule. No console or page errors were observed.
- Visual checks covered Timer, Calendar, Stats and Progress at 375, 768 and 1440 CSS pixels. Progress also had viewport overflow checks at 360, 480, 540, 720, 850, 960, 1019, 1020 and 1180 pixels. The mobile capsule now separates practice totals from the highlighted subject. No horizontal overflow appeared in the checked Progress layouts.
- For manual QA on a test account, use the native month picker and verify the results and count change together. Save a backdated result, then reopen it from the selected page. On a second device, finish a live session and check that returning to the first device clears the saved draft without duplicating the session. Validate a rollback before enabling the migration for real data.
