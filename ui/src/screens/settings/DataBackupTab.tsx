import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { api } from "../../api";
import { ConfirmButton } from "../../components/ConfirmButton";
import { Details } from "../../components/Details";
import { FileButton } from "../../components/FileButton";
import type {
  BackupImportSummary,
  BackupSyncStatus,
  CustomThemeRecord,
  DesktopPrefs,
  GdriveSnapshotInfo,
  RestoreDiffPreview,
} from "../../types";
import { formatError, formatImportSummary, formatTimestamp } from "../../utils/format";

interface DataBackupTabProps {
  timeFormat: "12h" | "24h";
  customThemes: CustomThemeRecord[];
  desktopPrefs: DesktopPrefs | null;
  onDesktopPrefsChange: (prefs: DesktopPrefs) => void;
  syncStatus: BackupSyncStatus | null;
  onSyncStatusChange: (status: BackupSyncStatus) => void;
  onAfterClearData: () => Promise<BackupSyncStatus | null>;
  onSaved: () => Promise<void>;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}

export function DataBackupTab({
  timeFormat,
  customThemes,
  desktopPrefs,
  onDesktopPrefsChange,
  syncStatus,
  onSyncStatusChange,
  onAfterClearData,
  onSaved,
  onNotify,
  onError,
}: DataBackupTabProps) {
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [busyBackup, setBusyBackup] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    rawJson: string;
    mode: "merge" | "replace";
    preview?: RestoreDiffPreview;
  } | null>(null);
  const [lastImport, setLastImport] = useState<BackupImportSummary | null>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);

  const [clearDataConfirm, setClearDataConfirm] = useState("");
  const [clearThemesToo, setClearThemesToo] = useState(false);
  const [busyClearData, setBusyClearData] = useState(false);

  const [busySync, setBusySync] = useState(false);
  const [pendingCloudRestore, setPendingCloudRestore] = useState<"local" | "gdrive" | null>(null);
  const [gdriveSnapshots, setGdriveSnapshots] = useState<GdriveSnapshotInfo[]>([]);
  const [showGdriveHistory, setShowGdriveHistory] = useState(false);
  const [loadingGdriveSnapshots, setLoadingGdriveSnapshots] = useState(false);
  const [pendingGdrivePreview, setPendingGdrivePreview] = useState<{
    fileId: string | null;
    preview: RestoreDiffPreview;
  } | null>(null);

  const gdrivePreviewRef = useRef<HTMLDivElement | null>(null);
  const prevGdriveFocusRef = useRef<HTMLElement | null>(null);
  const importModeId = useId();

  useEffect(() => {
    if (!pendingGdrivePreview) {
      prevGdriveFocusRef.current?.focus();
      prevGdriveFocusRef.current = null;
      return;
    }
    prevGdriveFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => {
      const first = gdrivePreviewRef.current?.querySelector<HTMLElement>(
        'button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      first?.focus();
    }, 0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setPendingGdrivePreview(null);
      } else if (e.key === "Tab" && gdrivePreviewRef.current) {
        const focusables = Array.from(
          gdrivePreviewRef.current.querySelectorAll<HTMLElement>("button:not([disabled])"),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [pendingGdrivePreview]);

  async function handleExportBackup() {
    try {
      setBusyBackup(true);
      const raw = await api.exportBackupJson();
      const fileName = `focus-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const savedPath = await api.saveJsonFile(fileName, raw, "json", "Export backup");
      if (savedPath) {
        onNotify(`Saved backup to ${savedPath}`);
      }
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusyBackup(false);
    }
  }

  async function executeImport(raw: string, mode: "merge" | "replace") {
    try {
      setBusyBackup(true);
      const summary = await api.importBackupJson(raw, mode);
      setLastImport(summary);
      setPendingImport(null);
      if (backupInputRef.current) {
        backupInputRef.current.value = "";
      }
      await onSaved();
      onNotify(`Imported ${formatImportSummary(summary)}.`);
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusyBackup(false);
    }
  }

  async function handleImportBackup(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      onError("Backup file exceeds 25 MB limit.");
      if (backupInputRef.current) backupInputRef.current.value = "";
      return;
    }
    try {
      const raw = await file.text();
      const preview = await api.previewLocalBackupDiff(raw, file.name);
      setPendingImport({ fileName: file.name, rawJson: raw, mode: importMode, preview });
      if (backupInputRef.current) backupInputRef.current.value = "";
    } catch (err) {
      onError(formatError(err));
    }
  }

  async function handleClearAllLocalData() {
    if (clearDataConfirm.trim() !== "DELETE") return;
    try {
      setBusyClearData(true);
      await api.clearAllLocalData(clearThemesToo);
      setClearDataConfirm("");
      setClearThemesToo(false);
      setLastImport(null);
      setPendingImport(null);
      setPendingCloudRestore(null);
      setGdriveSnapshots([]);
      setShowGdriveHistory(false);
      setPendingGdrivePreview(null);
      const nextSync = await onAfterClearData();
      onNotify(
        nextSync?.localPausedAfterClear
          ? "Cleared all local study data. Folder backup is paused."
          : "Cleared all local study data.",
      );
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusyClearData(false);
    }
  }

  async function handleChooseLocalSyncFolder() {
    try {
      setBusySync(true);
      const picked = await api.pickLocalSyncFolder();
      if (!picked) return;
      const next = await api.configureLocalSync(true, picked);
      onSyncStatusChange(next);
      onNotify("Backup folder set.");
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusySync(false);
    }
  }

  async function handleSelectSuggestedFolder(path: string, label: string) {
    try {
      setBusySync(true);
      const next = await api.configureLocalSync(true, path);
      onSyncStatusChange(next);
      onNotify(`Backups now go to ${label}.`);
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusySync(false);
    }
  }

  async function handleToggleLocalSync(enabled: boolean) {
    try {
      setBusySync(true);
      const next = await api.configureLocalSync(enabled, syncStatus?.localSyncDir);
      onSyncStatusChange(next);
      onNotify(enabled ? "Automatic folder backup is on." : "Automatic folder backup is off.");
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusySync(false);
    }
  }

  async function handleOpenLocalSyncFolder() {
    try {
      await api.openLocalSyncFolder();
    } catch (err) {
      onError(formatError(err));
    }
  }

  async function handleSyncTarget(target: "local" | "gdrive") {
    try {
      setBusySync(true);
      const res = await api.syncBackupsNow(target);
      onSyncStatusChange(res.status);
      if (target === "gdrive") {
        if (showGdriveHistory) {
          const fresh = await api.listGdriveSnapshots().catch(() => null);
          if (fresh) setGdriveSnapshots(fresh);
        } else {
          setGdriveSnapshots([]);
        }
      }
      onNotify(
        target === "local"
          ? "Saved a backup to your folder."
          : "Saved a backup to Google Drive.",
      );
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusySync(false);
    }
  }

  async function handleConnectGoogleDrive() {
    try {
      setBusySync(true);
      const next = await api.connectGoogleDrive();
      onSyncStatusChange(next);
      onNotify("Connected Google Drive.");
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusySync(false);
    }
  }

  async function handleDisconnectGoogleDrive() {
    try {
      setBusySync(true);
      const next = await api.disconnectGoogleDrive();
      onSyncStatusChange(next);
      setGdriveSnapshots([]);
      setShowGdriveHistory(false);
      setPendingGdrivePreview(null);
      onNotify("Disconnected Google Drive.");
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusySync(false);
    }
  }

  async function handleToggleGdriveHistory() {
    if (showGdriveHistory) {
      setShowGdriveHistory(false);
      return;
    }
    try {
      setLoadingGdriveSnapshots(true);
      setPendingGdrivePreview(null);
      const list = await api.listGdriveSnapshots();
      setGdriveSnapshots(list);
      if (list.length === 0) {
        setShowGdriveHistory(false);
        onNotify("No Focus backups found in Google Drive.");
      } else {
        setShowGdriveHistory(true);
      }
    } catch (err) {
      const next = await api.getBackupSyncStatus().catch(() => null);
      if (next) onSyncStatusChange(next);
      onError(formatError(err));
    } finally {
      setLoadingGdriveSnapshots(false);
    }
  }

  async function handlePreviewGdriveRestore(fileId: string | null, snapshotName: string | null) {
    try {
      setBusySync(true);
      setShowGdriveHistory(false);
      const preview = await api.previewGdriveSnapshotDiff(fileId, snapshotName);
      setPendingGdrivePreview({ fileId, preview });
    } catch (err) {
      const next = await api.getBackupSyncStatus().catch(() => null);
      if (next) onSyncStatusChange(next);
      onError(formatError(err));
    } finally {
      setBusySync(false);
    }
  }

  async function handleConfirmGdrivePreviewRestore(mode: "merge" | "replace") {
    if (!pendingGdrivePreview) return;
    try {
      setBusySync(true);
      const summary = await api.restoreGdriveSnapshot(pendingGdrivePreview.fileId, mode);
      setLastImport(summary);
      setPendingGdrivePreview(null);
      await onSaved();
      const next = await api.getBackupSyncStatus();
      onSyncStatusChange(next);
      onNotify(`Restored ${formatImportSummary(summary)}.`);
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusySync(false);
    }
  }

  async function handleUndoLastReplace() {
    try {
      setBusySync(true);
      const summary = await api.undoLastReplace();
      setLastImport(summary);
      await onSaved();
      const next = await api.getBackupSyncStatus();
      onSyncStatusChange(next);
      onNotify(`Reverted last replace (${formatImportSummary(summary)}).`);
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusySync(false);
    }
  }

  async function handleConfirmCloudRestore(
    source: "local" | "gdrive",
    mode: "merge" | "replace",
  ) {
    try {
      setBusySync(true);
      const summary =
        source === "local"
          ? await api.restoreLatestLocalBackup(mode)
          : await api.restoreLatestGdriveBackup(mode);
      setLastImport(summary);
      setPendingCloudRestore(null);
      await onSaved();
      const next = await api.getBackupSyncStatus();
      onSyncStatusChange(next);
      onNotify(`Restored ${formatImportSummary(summary)}.`);
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusySync(false);
    }
  }

  return (
    <div className="focus-settings-grid">
      {/* LEFT: MANUAL EXPORT/IMPORT + CLEAR DATA */}
      <div className="min-w-0">
        <section aria-label="Export a backup">
          <h2 className="focus-settings-heading">Export a backup</h2>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[0.8125rem] text-[var(--text-secondary)]">
              Everything in the app, in one file.
            </p>
            <button
              type="button"
              className="focus-btn focus-btn-primary shrink-0"
              disabled={busyBackup}
              onClick={() => void handleExportBackup()}
            >
              {busyBackup ? "Working…" : "Export backup"}
            </button>
          </div>
        </section>

        <section className="focus-settings-divider" aria-label="Import a backup">
          <h2 className="focus-settings-heading">Import a backup</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label htmlFor={importModeId} className="block section-lbl mb-1">
                How to import
              </label>
              <select
                id={importModeId}
                className="focus-input"
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as "merge" | "replace")}
              >
                <option value="merge">Merge with my data</option>
                <option value="replace">Replace my data</option>
              </select>
            </div>

            <div>
              <FileButton
                inputRef={backupInputRef}
                accept=".json,application/json"
                disabled={busyBackup}
                onChange={(e) => void handleImportBackup(e)}
              >
                Choose backup file…
              </FileButton>
            </div>
          </div>

          {pendingImport && (
            <div
              className={`mt-3 border ${
                pendingImport.mode === "replace"
                  ? "border-[var(--danger)]"
                  : "border-[var(--border)]"
              } bg-[var(--bg-subtle)] p-3 space-y-2.5 rounded-[var(--radius-sm)]`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="text-[0.8125rem] min-w-0 break-words">
                  {pendingImport.mode === "replace" ? (
                    <>
                      <strong>Replace all your data</strong> with &ldquo;{pendingImport.fileName}
                      &rdquo;?
                    </>
                  ) : (
                    <>
                      <strong>Merge the backup</strong> &ldquo;{pendingImport.fileName}&rdquo;?
                    </>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    className={
                      pendingImport.mode === "replace"
                        ? "focus-btn focus-btn-danger"
                        : "focus-btn focus-btn-primary"
                    }
                    disabled={busyBackup}
                    onClick={() => void executeImport(pendingImport.rawJson, pendingImport.mode)}
                  >
                    {busyBackup
                      ? pendingImport.mode === "replace"
                        ? "Replacing…"
                        : "Merging…"
                      : pendingImport.mode === "replace"
                        ? "Confirm replace"
                        : "Confirm merge"}
                  </button>
                  <button
                    type="button"
                    className="focus-btn"
                    disabled={busyBackup}
                    onClick={() => setPendingImport(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
              {pendingImport.preview && (
                <div className="space-y-1.5 border-t border-[var(--border)] pt-2">
                  {pendingImport.preview.warnsFewerData && (
                    <div className="rounded-[var(--radius-sm)] border border-[var(--amber)] bg-[var(--surface)] px-2.5 py-1.5 text-[0.75rem] text-[var(--amber)]">
                      This backup has fewer roadmaps or sessions than you have now.
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-1 text-[0.75rem] tabular-nums">
                    <span />
                    <span className="text-[var(--muted)]">Now</span>
                    <span className="text-[var(--muted)]">Backup</span>
                    <span>Roadmaps</span>
                    <span>{pendingImport.preview.local.roadmaps}</span>
                    <span>{pendingImport.preview.snapshot.roadmaps}</span>
                    <span>Topics</span>
                    <span>{pendingImport.preview.local.topics}</span>
                    <span>{pendingImport.preview.snapshot.topics}</span>
                    <span>Sessions</span>
                    <span>{pendingImport.preview.local.sessions}</span>
                    <span>{pendingImport.preview.snapshot.sessions}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {lastImport && (
            <div className="mt-2.5 text-[0.75rem] text-[var(--muted)] border-t border-[var(--border)] pt-2 tabular-nums">
              Last import: {lastImport.roadmapsImported} roadmaps, {lastImport.milestonesImported}{" "}
              milestones, {lastImport.topicsImported} topics, {lastImport.sessionsImported}{" "}
              sessions.
              {lastImport.rowsUpdated > 0 &&
                ` ${lastImport.rowsUpdated} existing items updated with newer edits.`}
            </div>
          )}
        </section>

        <section className="focus-settings-divider" aria-label="Clear all local data">
          <h2 className="focus-settings-heading">Clear all data</h2>
          <p className="text-[0.8125rem] text-[var(--text-secondary)] mb-2">
            Deletes your study data on this device. A safety copy is saved first. Type{" "}
            <code className="text-[var(--text-primary)]">DELETE</code> to confirm.
          </p>
          {customThemes.length > 0 && (
            <div className="mb-2">
              <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
                <span className="focus-chk">
                  <input
                    type="checkbox"
                    checked={clearThemesToo}
                    onChange={(e) => setClearThemesToo(e.target.checked)}
                  />
                  <span className="focus-chk-box" aria-hidden="true" />
                </span>
                <span className="text-[0.8125rem]">
                  Also delete custom themes and reset appearance ({customThemes.length})
                </span>
              </label>
              {clearThemesToo && desktopPrefs?.syncThemes === false && (
                <p className="text-[0.75rem] text-[var(--danger)]">
                  Themes are not included in your backups, so they can&rsquo;t be brought back.
                </p>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              autoComplete="off"
              type="text"
              className="focus-input max-w-[140px] text-xs"
              placeholder="Type DELETE"
              aria-label="Type DELETE to confirm clearing local data"
              value={clearDataConfirm}
              onChange={(e) => setClearDataConfirm(e.target.value)}
            />
            <button
              type="button"
              className="focus-btn focus-btn-danger"
              disabled={clearDataConfirm.trim() !== "DELETE" || busyClearData}
              onClick={() => void handleClearAllLocalData()}
            >
              {busyClearData ? "Clearing…" : "Clear all data"}
            </button>
          </div>
          <div className="mt-3">
            <Details summary="What gets deleted and what stays">
              <li>
                <strong>Deleted:</strong> roadmaps, sessions, timetable, tasks, calendars, streaks,
                your name and timer settings. Google Drive is disconnected.
                {clearThemesToo && " Custom themes and appearance settings are also reset."}
              </li>
              <li>
                <strong>Kept:</strong>{" "}
                {clearThemesToo
                  ? "reminder and window settings, and the backups you already have."
                  : "themes and appearance settings, reminder and window settings, and the backups you already have."}
              </li>
              <li>
                Automatic folder backup is paused, so new backups don&rsquo;t replace the ones you
                have.
              </li>
              <li>To bring your data back, use Undo last replace.</li>
            </Details>
          </div>
        </section>
      </div>

      <div className="focus-vertical-rule" aria-hidden="true" />

      {/* RIGHT: AUTOMATIC BACKUP (PHASE D) */}
      <section className="min-w-0" aria-label="Automatic backup">
        <h2 className="focus-settings-heading">Automatic backup</h2>
        <p className="text-[0.8125rem] text-[var(--text-secondary)] mb-2">
          Saved when you quit, and once a day after studying.
        </p>

        <div className="mb-3">
          <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
            <span className="focus-chk">
              <input
                type="checkbox"
                checked={desktopPrefs?.syncThemes ?? true}
                onChange={(e) => {
                  const next = e.target.checked;
                  void api
                    .updateDesktopPrefs({ syncThemes: next })
                    .then((prefs) => onDesktopPrefsChange(prefs))
                    .catch((err) => onError(formatError(err)));
                }}
              />
              <span className="focus-chk-box" aria-hidden="true" />
            </span>
            <span className="text-[0.8125rem]">Include my themes</span>
          </label>
        </div>

        {/* Destination 1: Local Sync Folder */}
        <div className="border-t border-[var(--border-subtle)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-2">
              <span className="text-[0.875rem] font-medium">Folder on this computer</span>
              {syncStatus?.localSyncDir && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-[0.75rem] text-[var(--muted)]">
                  <span className="focus-chk">
                    <input
                      type="checkbox"
                      disabled={busySync}
                      checked={syncStatus.localSyncEnabled}
                      onChange={(e) => void handleToggleLocalSync(e.target.checked)}
                    />
                    <span className="focus-chk-box" aria-hidden="true" />
                  </span>
                  <span>Automatic</span>
                </label>
              )}
            </div>
            <span className="text-[0.75rem] text-[var(--muted)] tabular-nums">
              {syncStatus?.lastLocalSyncedAt
                ? `Saved ${formatTimestamp(new Date(syncStatus.lastLocalSyncedAt), timeFormat)}`
                : "No backup yet"}
              {syncStatus?.localSyncDir ? ` · ${syncStatus.localSnapshotCount} of 7 kept` : ""}
            </span>
          </div>

          {syncStatus?.localSyncDir ? (
            <p
              className="text-[0.75rem] text-[var(--text-secondary)] truncate mb-2"
              data-tip={syncStatus.localSyncDir}
            >
              {syncStatus.localSyncDir}
            </p>
          ) : (
            <div className="mb-2">
              <p className="text-[0.8125rem] text-[var(--text-secondary)] mb-1.5">
                Keeps the last 7 backups.
              </p>
              {syncStatus && syncStatus.suggestedFolders.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {syncStatus.suggestedFolders.map((s) => (
                    <button
                      key={s.path}
                      type="button"
                      className="focus-btn text-[0.75rem] py-1 px-2.5 min-h-[32px]"
                      disabled={busySync}
                      data-tip={s.path}
                      onClick={() => void handleSelectSuggestedFolder(s.path, s.label)}
                    >
                      Use {s.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {syncStatus?.localPausedAfterClear && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border border-[var(--border)] rounded-[var(--radius-sm)] px-3 py-2">
              <span className="text-[0.75rem] text-[var(--muted)]">
                Paused when you cleared your data, so new backups don&rsquo;t replace your older
                ones.
              </span>
              <button
                type="button"
                className="focus-btn"
                disabled={busySync}
                onClick={() => void handleToggleLocalSync(true)}
              >
                Turn back on
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="focus-btn"
              disabled={busySync}
              onClick={() => void handleChooseLocalSyncFolder()}
            >
              {syncStatus?.localSyncDir ? "Change folder…" : "Choose folder…"}
            </button>
            {syncStatus?.localSyncDir && (
              <>
                {syncStatus.localPausedAfterClear && syncStatus.localSnapshotCount >= 7 ? (
                  <ConfirmButton
                    className="min-w-[7.5rem]"
                    label="Sync now"
                    confirmLabel="Sync anyway?"
                    confirmDetail="This replaces your oldest backup with your data as it is now."
                    disabled={busySync}
                    onConfirm={() => void handleSyncTarget("local")}
                  />
                ) : (
                  <button
                    type="button"
                    className="focus-btn"
                    disabled={busySync}
                    onClick={() => void handleSyncTarget("local")}
                  >
                    Sync now
                  </button>
                )}
                {syncStatus.localSnapshotCount > 0 && (
                  <button
                    type="button"
                    className="focus-btn"
                    disabled={busySync}
                    onClick={() => setPendingCloudRestore("local")}
                  >
                    Restore latest
                  </button>
                )}
                <button
                  type="button"
                  className="focus-btn"
                  disabled={busySync}
                  onClick={() => void handleOpenLocalSyncFolder()}
                >
                  Open folder
                </button>
              </>
            )}
          </div>
        </div>

        {/* Destination 2: Google Drive (appData) */}
        <div className="focus-settings-divider">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="min-w-0">
              <span className="text-[0.875rem] font-medium">Google Drive</span>
              {syncStatus?.gdriveConnected && syncStatus.gdriveAccountEmail && (
                <span className="ml-2 text-[0.75rem] text-[var(--muted)] truncate">
                  {syncStatus.gdriveAccountEmail}
                </span>
              )}
            </div>
            <span className="text-[0.75rem] text-[var(--muted)] tabular-nums">
              {syncStatus?.gdriveConnected
                ? syncStatus.lastGdriveSyncedAt
                  ? `Saved ${formatTimestamp(new Date(syncStatus.lastGdriveSyncedAt), timeFormat)}`
                  : "No backup yet"
                : syncStatus?.gdriveCredentialsConfigured
                  ? "Not connected"
                  : "Not available in this build"}
            </span>
          </div>
          <p className="mb-2 text-[0.8125rem] text-[var(--text-secondary)]">
            {syncStatus?.gdriveConnected
              ? "Press Sync now before you switch devices."
              : "Keeps backups in a private app folder. Focus can't see your other files."}
          </p>

          <div className="flex flex-wrap items-center gap-1.5">
            {!syncStatus?.gdriveConnected ? (
              <button
                type="button"
                className="focus-btn"
                disabled={busySync || !syncStatus?.gdriveCredentialsConfigured}
                onClick={() => void handleConnectGoogleDrive()}
              >
                {busySync ? "Connecting…" : "Connect Google Drive"}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="focus-btn"
                  disabled={busySync}
                  onClick={() => void handleSyncTarget("gdrive")}
                >
                  {busySync ? "Syncing…" : "Sync now"}
                </button>
                <button
                  type="button"
                  className="focus-btn"
                  disabled={busySync}
                  aria-expanded={Boolean(pendingGdrivePreview)}
                  onClick={() => {
                    if (pendingGdrivePreview) {
                      setPendingGdrivePreview(null);
                    } else {
                      void handlePreviewGdriveRestore(null, null);
                    }
                  }}
                >
                  {pendingGdrivePreview ? "Close preview" : "Preview latest"}
                </button>
                <button
                  type="button"
                  className="focus-btn"
                  disabled={busySync || loadingGdriveSnapshots}
                  aria-expanded={showGdriveHistory}
                  onClick={() => void handleToggleGdriveHistory()}
                >
                  {loadingGdriveSnapshots
                    ? "Loading…"
                    : showGdriveHistory
                      ? "Close history"
                      : "History"}
                </button>
                <ConfirmButton
                  label="Disconnect"
                  confirmLabel="Confirm disconnect"
                  disabled={busySync}
                  onConfirm={() => void handleDisconnectGoogleDrive()}
                />
              </>
            )}
          </div>

          {syncStatus?.gdriveConnected && showGdriveHistory && gdriveSnapshots.length > 0 && (
            <div className="mt-3 max-h-56 overflow-y-auto border border-[var(--border)] rounded-[var(--radius-sm)] divide-y divide-[var(--border)]">
              {gdriveSnapshots.map((snap, idx) => (
                <div
                  key={snap.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[0.75rem]"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    {idx === 0 && (
                      <span className="rounded-[3px] border border-[var(--accent)] px-1.5 py-0.5 text-[0.75rem] text-[var(--accent-fg)]">
                        Latest
                      </span>
                    )}
                    <span className="rounded-[3px] border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[0.75rem]">
                      {snap.deviceType}
                    </span>
                    <span className="truncate text-[var(--text-primary)]">{snap.name}</span>
                    {snap.sizeBytes != null && (
                      <span className="text-[var(--muted)] shrink-0">
                        ({Math.max(1, Math.round(snap.sizeBytes / 1024))} KB)
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="focus-btn shrink-0"
                    disabled={busySync}
                    onClick={() => void handlePreviewGdriveRestore(snap.id, snap.name)}
                  >
                    Preview
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {pendingGdrivePreview && (
          <div
            ref={gdrivePreviewRef}
            role="dialog"
            aria-modal="true"
            aria-label="Compare before restoring"
            className="mt-3 border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-3.5 rounded-[var(--radius-sm)] space-y-2.5"
          >
            <div className="text-[0.8125rem] font-medium">
              Restore preview:{" "}
              <span className="text-[0.75rem]">
                {pendingGdrivePreview.preview.snapshotName ?? "Google Drive backup"}
              </span>
            </div>
            {pendingGdrivePreview.preview.warnsFewerData && (
              <div className="rounded-[var(--radius-sm)] border border-[var(--amber)] bg-[var(--surface)] px-2.5 py-1.5 text-[0.75rem] text-[var(--amber)]">
                This backup has fewer roadmaps or sessions than you have now.
              </div>
            )}
            <div className="grid grid-cols-3 gap-1.5 text-[0.75rem] tabular-nums">
              <span />
              <span className="text-[var(--muted)]">Now</span>
              <span className="text-[var(--muted)]">Backup</span>
              <span>Roadmaps</span>
              <span>{pendingGdrivePreview.preview.local.roadmaps}</span>
              <span>{pendingGdrivePreview.preview.snapshot.roadmaps}</span>
              <span>Topics</span>
              <span>{pendingGdrivePreview.preview.local.topics}</span>
              <span>{pendingGdrivePreview.preview.snapshot.topics}</span>
              <span>Sessions</span>
              <span>{pendingGdrivePreview.preview.local.sessions}</span>
              <span>{pendingGdrivePreview.preview.snapshot.sessions}</span>
              <span>Schedules</span>
              <span>{pendingGdrivePreview.preview.local.schedules}</span>
              <span>{pendingGdrivePreview.preview.snapshot.schedules}</span>
              <span>Tasks</span>
              <span>{pendingGdrivePreview.preview.local.oneOffTasks}</span>
              <span>{pendingGdrivePreview.preview.snapshot.oneOffTasks}</span>
              <span>Themes</span>
              <span>{pendingGdrivePreview.preview.local.customThemes}</span>
              <span>{pendingGdrivePreview.preview.snapshot.customThemes}</span>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                className="focus-btn focus-btn-primary"
                disabled={busySync}
                onClick={() => void handleConfirmGdrivePreviewRestore("merge")}
              >
                Merge
              </button>
              <button
                type="button"
                className="focus-btn focus-btn-danger"
                disabled={busySync}
                onClick={() => void handleConfirmGdrivePreviewRestore("replace")}
              >
                Replace all
              </button>
              <button
                type="button"
                className="focus-btn"
                disabled={busySync}
                onClick={() => setPendingGdrivePreview(null)}
              >
                Cancel
              </button>
              {gdriveSnapshots.length > 0 && (
                <button
                  type="button"
                  className="focus-btn ml-auto"
                  disabled={busySync}
                  onClick={() => {
                    setPendingGdrivePreview(null);
                    setShowGdriveHistory(true);
                  }}
                >
                  ← History
                </button>
              )}
            </div>
          </div>
        )}

        {syncStatus?.hasPreRestoreSafetyBackup && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border border-[var(--border)] rounded-[var(--radius-sm)] px-3 py-2">
            <span className="text-[0.75rem] text-[var(--muted)]">
              A safety copy from before your last replace or clear.
            </span>
            <ConfirmButton
              label="Undo last replace"
              confirmLabel="Confirm undo"
              disabled={busySync}
              onConfirm={() => void handleUndoLastReplace()}
            />
          </div>
        )}

        <div className="mt-3">
          <Details summary="How backups work">
            <li>
              Backups are saved when you quit the app fully, not when it stays in the tray. Nothing
              is restored until you choose to.
            </li>
            <li>
              <strong>Moving to another device:</strong> press Sync now here, then Preview latest
              and Replace all there.
            </li>
            <li>
              <strong>Studied on both devices?</strong> Choose Merge. The newer change wins, but
              things you deleted on only one of them come back.
            </li>
            <li>
              Replace all saves a safety copy first, so you can undo it. Google Drive keeps 7
              backups for each device.
            </li>
            <li>
              Backups are not encrypted and include your calendar links. Don&apos;t share a file
              with a private calendar in it.
            </li>
          </Details>
        </div>

        {pendingCloudRestore && (
          <div className="mt-3 border border-[var(--border)] bg-[var(--bg-subtle)] p-3 flex flex-wrap items-center justify-between gap-2.5 rounded-[var(--radius-sm)]">
            <span className="text-[0.8125rem]">
              Restore the latest{" "}
              <strong>{pendingCloudRestore === "local" ? "folder" : "Google Drive"}</strong> backup?
            </span>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                className="focus-btn focus-btn-primary"
                disabled={busySync}
                onClick={() => void handleConfirmCloudRestore(pendingCloudRestore, "merge")}
              >
                Merge
              </button>
              <button
                type="button"
                className="focus-btn focus-btn-danger"
                disabled={busySync}
                onClick={() => void handleConfirmCloudRestore(pendingCloudRestore, "replace")}
              >
                Replace all
              </button>
              <button
                type="button"
                className="focus-btn"
                disabled={busySync}
                onClick={() => setPendingCloudRestore(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
