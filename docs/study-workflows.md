# Study workflows

## Integration

Focus Desktop and the web server share the PostgreSQL schema. The updated clients and server require the migration in `database/migrations/20261224_study_workflows.sql` after the earlier migrations. The desktop embeds the migrations and web assets when built. The installed application will continue to show the old behavior until a new version is built and installed. Keep the server, desktop and database versions aligned.

Odd Subject owns the mastery level for linked topics. Focus displays learning, practiced or mastered and shows unlearned topics as untouched. Practicing and reviewing share the practiced stage. Unlinking restores the previous Focus stage. Review grades change the schedule independently.

Review dates follow the local civil day. A first rating schedules another review in one day for Again, two for Hard, three for Good or seven for Easy. Later Hard, Good and Easy ratings use 1.25, 2 and 3 times the previous interval, rounded up, with a 365-day limit. Reviewing topics without an explicit date are due today. Focus tasks and study time retain the 05:00 study-day boundary.

The database saves pending records by ID and retires the corresponding active timer in the interval transaction. A disconnected device still needs to reach PostgreSQL to persist new work. Keep the app open until a failed save succeeds. Forced process termination before a successful write can lose unsynced changes.

## Manual checks on an isolated account

1. Search Explore for both “Sets” and “Himpunan”. Save a single topic, then its roadmap. Check that the library contains one copy. Open its topic page and check that there are no input fields. Change mastery on Mastery and verify the linked Focus syllabus row follows. Grade the review and verify mastery stays unchanged.
2. Open a topic in Focus, cancel and refresh. The dismissed prompt should stay gone. Open a new handoff, confirm the subject once, then start a session. A later handoff for that topic should remember the subject.
3. Create a task with a linked topic and a time estimate, then start it from Today. Pause in Odd Subject, resume from the tray and finish in Focus. Confirm one session, a linked topic history entry and updated task minutes. Check Stats and mark the task done explicitly.
4. Test Compact above another window and Fullscreen at a normal desktop size. Exit or press Escape to restore the window. With a short custom timer and automatic breaks enabled, expect one notification per completion. Disable each notification independently and verify custom text. Check the tray menu on systems that hide tray titles.
5. With a disposable test database, simulate a save failure, choose Quit and verify that the app stays open with a retry path. After reconnecting, retry and check for exactly one saved interval. Test a locked keyring separately from an unavailable database.
6. In Settings, enable and disable Launch at login. The installed Linux app should create and remove its own autostart entry while leaving unrelated entries alone.
7. On a disposable account, create a backup and make a visible change. Restore the backup after closing other tabs and finishing timers. Confirm the change is undone, a safety snapshot exists and account access and reading positions are preserved.
