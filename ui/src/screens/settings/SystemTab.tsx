import { useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { api } from "../../api";
import type { DesktopPrefs, DiagnosticsInfo } from "../../types";
import { formatError } from "../../utils/format";

interface SystemTabProps {
  desktopPrefs: DesktopPrefs | null;
  diagnostics: DiagnosticsInfo | null;
  busyDesktop: boolean;
  onUpdateDesktopPref: (patch: Partial<DesktopPrefs>) => Promise<void>;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}

export function SystemTab({
  desktopPrefs,
  diagnostics,
  busyDesktop,
  onUpdateDesktopPref,
  onNotify,
  onError,
}: SystemTabProps) {
  const [recordingShortcut, setRecordingShortcut] = useState(false);
  const [shortcutNotice, setShortcutNotice] = useState<string | null>(null);

  const isMac =
    typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.userAgent);
  const defaultShortcut = isMac ? "Super+Shift+Space" : "Ctrl+Shift+Space";

  async function handleTestNotification() {
    try {
      await api.testNotification();
      onNotify("Sent test notification.");
    } catch (err) {
      onError(formatError(err));
    }
  }

  async function handleOpenLogsFolder() {
    try {
      await api.openLogsFolder();
    } catch (err) {
      onError(formatError(err));
    }
  }

  async function handleExportDiagnosticLogs() {
    try {
      const savedPath = await api.exportDiagnosticLogs();
      if (savedPath) {
        onNotify(`Saved diagnostic logs to ${savedPath}`);
      }
    } catch (err) {
      onError(formatError(err));
    }
  }

  async function handleCopyLatestCrash() {
    if (!diagnostics?.latestCrashPreview) return;
    try {
      await navigator.clipboard.writeText(diagnostics.latestCrashPreview);
      onNotify("Copied latest crash report.");
    } catch (err) {
      onError(formatError(err));
    }
  }

  return (
    <div className="focus-settings-grid">
      {/* LEFT COLUMN: WINDOW & STARTUP + SCHEDULE REMINDERS */}
      <div className="min-w-0 space-y-4">
        <section className="min-w-0" aria-label="Window and startup">
          <h2 className="focus-settings-heading">Window &amp; startup</h2>
          <div className="flex flex-col gap-0.5">
            <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
              <span className="focus-chk">
                <input
                  type="checkbox"
                  disabled={busyDesktop || !desktopPrefs}
                  checked={desktopPrefs?.launchAtStartup ?? false}
                  onChange={(e) =>
                    void onUpdateDesktopPref({ launchAtStartup: e.target.checked })
                  }
                />
                <span className="focus-chk-box" aria-hidden="true" />
              </span>
              <span className="text-[0.875rem]">Open Focus when the computer starts</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
              <span className="focus-chk">
                <input
                  type="checkbox"
                  disabled={busyDesktop || !desktopPrefs}
                  checked={desktopPrefs?.startMinimizedToTray ?? false}
                  onChange={(e) =>
                    void onUpdateDesktopPref({ startMinimizedToTray: e.target.checked })
                  }
                />
                <span className="focus-chk-box" aria-hidden="true" />
              </span>
              <span className="text-[0.875rem]">Start hidden in the tray</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
              <span className="focus-chk">
                <input
                  type="checkbox"
                  disabled={busyDesktop || !desktopPrefs}
                  checked={desktopPrefs?.minimizeToTrayOnClose ?? false}
                  onChange={(e) =>
                    void onUpdateDesktopPref({ minimizeToTrayOnClose: e.target.checked })
                  }
                />
                <span className="focus-chk-box" aria-hidden="true" />
              </span>
              <span className="text-[0.875rem]">Keep running in the tray when closed</span>
            </label>
          </div>
        </section>

        <section className="focus-settings-divider space-y-2.5" aria-label="Schedule reminders">
          <h2 className="focus-settings-heading">Reminders</h2>

          <label className="flex items-center gap-2 cursor-pointer min-h-[36px]">
            <span className="focus-chk">
              <input
                type="checkbox"
                checked={desktopPrefs?.taskRemindersEnabled ?? true}
                disabled={busyDesktop || !desktopPrefs}
                onChange={(e) =>
                  void onUpdateDesktopPref({ taskRemindersEnabled: e.target.checked })
                }
              />
              <span className="focus-chk-box" aria-hidden="true" />
            </span>
            <span className="text-[0.875rem]">Remind me about tasks and study blocks</span>
          </label>

          <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
            <div>
              <label htmlFor="focus-pre-reminder" className="block section-lbl mb-1">
                Remind me before classes and events
              </label>
              <select
                id="focus-pre-reminder"
                className="focus-input max-w-[14rem]"
                disabled={busyDesktop || !desktopPrefs}
                value={desktopPrefs?.classReminderMinutes ?? 10}
                onChange={(e) =>
                  void onUpdateDesktopPref({ classReminderMinutes: Number(e.target.value) })
                }
              >
                <option value={0}>Off</option>
                <option value={5}>5 minutes before</option>
                <option value={10}>10 minutes before</option>
                <option value={15}>15 minutes before</option>
              </select>
            </div>
            <button
              type="button"
              className="focus-btn"
              disabled={busyDesktop}
              onClick={() => void handleTestNotification()}
            >
              Send a test
            </button>
          </div>
        </section>
      </div>

      <div className="focus-vertical-rule" aria-hidden="true" />

      {/* RIGHT COLUMN: COMPANION WIDGET + DIAGNOSTICS */}
      <div className="min-w-0 space-y-4">
        <section className="min-w-0 space-y-2" aria-label="Companion widget">
          <h2 className="focus-settings-heading">Widget</h2>
          <div>
            <div className="block section-lbl mb-1">Shortcut to show or hide it</div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={`focus-btn text-[0.8125rem] min-w-[180px] justify-center ${
                  recordingShortcut ? "focus-btn-primary" : ""
                }`}
                disabled={busyDesktop || !desktopPrefs}
                onClick={() => {
                  setShortcutNotice(null);
                  setRecordingShortcut((r) => !r);
                }}
                onBlur={() => {
                  if (recordingShortcut) {
                    setRecordingShortcut(false);
                    setShortcutNotice("Shortcut recording cancelled.");
                  }
                }}
                onKeyDown={(e: ReactKeyboardEvent<HTMLButtonElement>) => {
                  if (!recordingShortcut) return;
                  if (e.key === "Tab") {
                    setRecordingShortcut(false);
                    return;
                  }
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.key === "Escape") {
                    setRecordingShortcut(false);
                    setShortcutNotice("Shortcut recording cancelled.");
                    return;
                  }
                  const modifierOnly = [
                    "ControlLeft",
                    "ControlRight",
                    "ShiftLeft",
                    "ShiftRight",
                    "AltLeft",
                    "AltRight",
                    "MetaLeft",
                    "MetaRight",
                  ].includes(e.code);
                  if (modifierOnly) return;
                  if (!e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) return;
                  const parts: string[] = [];
                  if (e.ctrlKey) parts.push("Ctrl");
                  if (e.altKey) parts.push("Alt");
                  if (e.shiftKey) parts.push("Shift");
                  if (e.metaKey) parts.push("Super");
                  const code = e.code;
                  const keyLabel = code.startsWith("Key")
                    ? code.slice(3)
                    : code.startsWith("Digit")
                      ? code.slice(5)
                      : code === "Space"
                        ? "Space"
                        : e.key.length === 1
                          ? e.key.toUpperCase()
                          : e.key;
                  parts.push(keyLabel);
                  const combo = parts.join("+");
                  setRecordingShortcut(false);
                  setShortcutNotice(null);
                  void onUpdateDesktopPref({ widgetShortcut: combo });
                }}
              >
                {recordingShortcut
                  ? "Press shortcut… (Esc cancels)"
                  : desktopPrefs?.widgetShortcut || defaultShortcut}
              </button>
              <button
                type="button"
                className="focus-btn"
                disabled={
                  busyDesktop ||
                  !desktopPrefs ||
                  desktopPrefs.widgetShortcut === defaultShortcut
                }
                onClick={() => {
                  setShortcutNotice(null);
                  void onUpdateDesktopPref({ widgetShortcut: defaultShortcut });
                }}
              >
                Reset
              </button>
              {shortcutNotice && (
                <span className="text-[0.75rem] text-[var(--muted)]" role="status">
                  {shortcutNotice}
                </span>
              )}
            </div>
          </div>
        </section>

        <section className="focus-settings-divider space-y-2.5" aria-label="Diagnostics">
          <h2 className="focus-settings-heading">If something goes wrong</h2>
          <p className="text-[0.8125rem] text-[var(--text-secondary)]">
            Crash reports stay on this device and hold no study data.
            {diagnostics ? ` Saved so far: ${diagnostics.crashCount}.` : ""}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="focus-btn" onClick={() => void handleOpenLogsFolder()}>
              Open logs folder
            </button>
            <button
              type="button"
              className="focus-btn"
              onClick={() => void handleExportDiagnosticLogs()}
            >
              Export logs
            </button>
            {diagnostics?.latestCrashPreview && (
              <button
                type="button"
                className="focus-btn"
                onClick={() => void handleCopyLatestCrash()}
              >
                Copy last crash report
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
