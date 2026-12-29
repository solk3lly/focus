import { useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { api } from "../../api";
import { ColorSwatches } from "../../components/ColorSwatches";
import { ConfirmButton } from "../../components/ConfirmButton";
import { FileButton } from "../../components/FileButton";
import { Segmented } from "../../components/Segmented";
import { CURATED_SWATCHES, type CalendarSourceRecord } from "../../types";
import { formatError, formatTimestamp } from "../../utils/format";
import { resolveSwatchColor } from "../../utils/builtinThemes";
import { extractUrlHost } from "./shared";

interface CalendarSourcesPanelProps {
  sources: CalendarSourceRecord[];
  timeFormat: "12h" | "24h";
  timezone: string;
  onUpdated: () => Promise<void>;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}

function describeEvents({ eventCount, skippedEvents }: CalendarSourceRecord): string {
  const count = `${eventCount} event${eventCount === 1 ? "" : "s"}`;
  return skippedEvents > 0
    ? `${count}; ${skippedEvents} couldn't be read and were skipped`
    : count;
}

export function CalendarSourcesPanel({
  sources,
  timeFormat,
  timezone,
  onUpdated,
  onNotify,
  onError,
}: CalendarSourcesPanelProps) {
  const [feedTab, setFeedTab] = useState<"url" | "file">("url");
  const [urlName, setUrlName] = useState("");
  const [icalUrl, setIcalUrl] = useState("");
  const [urlColor, setUrlColor] = useState<string>(CURATED_SWATCHES[2].hex);
  const [subscribing, setSubscribing] = useState(false);

  const [fileName, setFileName] = useState("");
  const [fileColor, setFileColor] = useState<string>(CURATED_SWATCHES[1].hex);
  const [importingFile, setImportingFile] = useState(false);
  const [busySourceId, setBusySourceId] = useState<string | null>(null);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [editSourceName, setEditSourceName] = useState("");
  const [editSourceUrl, setEditSourceUrl] = useState("");
  const [editSourceColor, setEditSourceColor] = useState<string>(CURATED_SWATCHES[2].hex);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const urlNameId = useId();
  const urlInputId = useId();
  const fileNameId = useId();

  async function handleUrlSubscribe(e: FormEvent) {
    e.preventDefault();
    const trimmedName = urlName.trim();
    const trimmedUrl = icalUrl.trim();
    if (!trimmedName || !trimmedUrl) {
      onError("Enter a calendar name and its link.");
      return;
    }

    try {
      setSubscribing(true);
      const created = await api.addIcsUrlSource({
        name: trimmedName,
        icalUrl: trimmedUrl,
        color: urlColor,
      });
      setUrlName("");
      setIcalUrl("");
      await onUpdated();
      onNotify(`Added "${created.name}" (${describeEvents(created)})`);
    } catch (err) {
      onError(formatError(err));
    } finally {
      setSubscribing(false);
    }
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      onError("Calendar file exceeds the 5 MB limit.");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }

    try {
      setImportingFile(true);
      const rawIcs = await file.text();
      const unfoldedIcs = rawIcs.replace(/\r?\n[ \t]/g, "");
      const calNameMatch = /^X-WR-CALNAME(?:;[^:]*)?:(.+)$/im.exec(unfoldedIcs);
      const baseCalName =
        calNameMatch?.[1]?.trim() ||
        file.name.replace(/\.ics$/i, "").trim() ||
        "Calendar";
      const derivedName = fileName.trim() || baseCalName;
      const created = await api.addIcsFileSource({
        name: derivedName,
        rawIcs,
        color: fileColor,
      });
      setFileName("");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      await onUpdated();
      onNotify(`Imported "${created.name}" (${describeEvents(created)})`);
    } catch (err) {
      onError(formatError(err));
    } finally {
      setImportingFile(false);
    }
  }

  async function handleRefresh(source: CalendarSourceRecord) {
    try {
      setBusySourceId(source.id);
      const refreshed = await api.refreshIcsSource(source.id);
      await onUpdated();
      onNotify(`Refreshed "${refreshed.name}" (${describeEvents(refreshed)})`);
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusySourceId(null);
    }
  }

  async function handleToggle(source: CalendarSourceRecord) {
    try {
      setBusySourceId(source.id);
      await api.toggleCalendarSource(source.id, !source.active);
      await onUpdated();
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusySourceId(null);
    }
  }

  async function handleDelete(source: CalendarSourceRecord) {
    try {
      setBusySourceId(source.id);
      await api.deleteCalendarSource(source.id);
      await onUpdated();
      onNotify(`Removed calendar "${source.name}"`);
    } catch (err) {
      onError(formatError(err));
    } finally {
      setBusySourceId(null);
    }
  }

  async function handleRefreshAll() {
    if (refreshingAll) return;
    try {
      setRefreshingAll(true);
      await api.refreshAllIcsSources();
      await onUpdated();
      onNotify("Refreshed all calendar links");
    } catch (err) {
      onError(formatError(err));
    } finally {
      setRefreshingAll(false);
    }
  }

  const hasUrlSources = sources.some((s) => s.sourceKind === "url");

  return (
    <section className="pt-1">
      <div className="focus-split-2col-wide">
        {/* LEFT: ACTIVE FEEDS LIST */}
        <div className="min-w-0">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="focus-section-label">Your calendars</h2>
              <p className="text-[0.8125rem] text-[var(--text-secondary)] mt-1">
                Shown in your timetable, also when you are offline.
              </p>
            </div>
            {hasUrlSources && (
              <button
                type="button"
                className="focus-btn"
                disabled={refreshingAll}
                onClick={() => void handleRefreshAll()}
              >
                {refreshingAll ? "Refreshing…" : "Refresh all"}
              </button>
            )}
          </div>
          {sources.length === 0 ? (
            <div className="focus-empty-block text-[0.8125rem] text-[var(--text-secondary)]">
              No calendars yet. Add one with a link or a file.
            </div>
          ) : (
            <ul className="focus-card divide-y divide-[var(--border)]">
              {sources.map((src) => {
                const isBusy = busySourceId === src.id || refreshingAll;
                const isRevealed = revealedIds.has(src.id);
                const syncedDate = src.lastSyncedAt ? new Date(src.lastSyncedAt) : null;
                const syncedLabel =
                  syncedDate && !Number.isNaN(syncedDate.getTime())
                    ? formatTimestamp(syncedDate, timeFormat, timezone)
                    : null;
                return (
                  <li
                    key={src.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <span
                        aria-hidden="true"
                        className="focus-swatch-dot mt-1 shrink-0"
                        style={{ backgroundColor: resolveSwatchColor(src.color) }}
                      />
                      <div className="min-w-0">
                        <div className="font-medium text-[0.875rem] break-words">{src.name}</div>
                        <div className="text-[0.75rem] text-[var(--muted)] tabular-nums break-all">
                          {src.sourceKind === "url" ? "Link" : "File"} &middot; {src.eventCount}{" "}
                          event{src.eventCount === 1 ? "" : "s"}
                          {src.skippedEvents > 0 && ` · ${src.skippedEvents} skipped`}
                          {src.icalUrl &&
                            ` · ${isRevealed ? src.icalUrl : extractUrlHost(src.icalUrl)}`}
                        </div>
                        {syncedLabel && (
                          <div className="text-[0.75rem] text-[var(--muted)] tabular-nums mt-0.5">
                            Last synced {syncedLabel}
                          </div>
                        )}
                        {src.lastError && (
                          <div className="text-[0.75rem] text-[var(--amber)] mt-0.5 break-words">
                            Sync issue: {src.lastError}
                          </div>
                        )}
                        {src.icalUrl && (
                          <div className="mt-1 flex items-center gap-2">
                            <button
                              type="button"
                              className="focus-btn-quiet px-0 text-[0.75rem]"
                              onClick={() =>
                                setRevealedIds((prev) => {
                                  const next = new Set(prev);
                                  if (!next.delete(src.id)) next.add(src.id);
                                  return next;
                                })
                              }
                            >
                              {isRevealed ? "Hide link" : "Show link"}
                            </button>
                            <button
                              type="button"
                              className="focus-btn-quiet px-0 text-[0.75rem]"
                              onClick={() => {
                                if (!src.icalUrl) return;
                                void navigator.clipboard
                                  ?.writeText(src.icalUrl)
                                  .then(() => onNotify("Copied calendar link"))
                                  .catch(() => onError("Could not copy calendar link."));
                              }}
                            >
                              Copy
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="focus-btn"
                        aria-pressed={src.active}
                        disabled={isBusy}
                        onClick={() => void handleToggle(src)}
                      >
                        {src.active ? "Visible" : "Hidden"}
                      </button>

                      <button
                        type="button"
                        className="focus-btn"
                        disabled={isBusy}
                        onClick={() => {
                          if (editingSourceId === src.id) {
                            setEditingSourceId(null);
                          } else {
                            setEditingSourceId(src.id);
                            setEditSourceName(src.name);
                            setEditSourceUrl(src.icalUrl ?? "");
                            setEditSourceColor(src.color);
                          }
                        }}
                      >
                        {editingSourceId === src.id ? "Close" : "Edit"}
                      </button>

                      {src.sourceKind === "url" && (
                        <button
                          type="button"
                          className="focus-btn"
                          disabled={isBusy}
                          onClick={() => void handleRefresh(src)}
                        >
                          {isBusy ? "Refreshing…" : "Refresh"}
                        </button>
                      )}

                      <ConfirmButton
                        label="Remove"
                        confirmLabel="Confirm remove"
                        disabled={isBusy}
                        onConfirm={() => void handleDelete(src)}
                      />
                    </div>
                    {editingSourceId === src.id && (
                      <form
                        className="mt-3 w-full grid grid-cols-1 gap-3 border-t border-[var(--border)] pt-3 sm:grid-cols-3 items-end"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const trimmedName = editSourceName.trim();
                          if (!trimmedName) return;
                          void (async () => {
                            try {
                              setBusySourceId(src.id);
                              await api.updateCalendarSource(src.id, {
                                name: trimmedName,
                                color: editSourceColor,
                                ...(src.sourceKind === "url" && editSourceUrl.trim()
                                  ? { icalUrl: editSourceUrl.trim() }
                                  : {}),
                              });
                              setEditingSourceId(null);
                              await onUpdated();
                              onNotify(`Updated calendar "${trimmedName}"`);
                            } catch (err) {
                              onError(formatError(err));
                            } finally {
                              setBusySourceId(null);
                            }
                          })();
                        }}
                      >
                        <div>
                          <label className="block section-lbl mb-1">Name</label>
                          <input
                            autoComplete="off"
                            type="text"
                            className="focus-input"
                            value={editSourceName}
                            onChange={(e) => setEditSourceName(e.target.value)}
                            required
                          />
                        </div>
                        {src.sourceKind === "url" && (
                          <div>
                            <label className="block section-lbl mb-1">Link</label>
                            <input
                              autoComplete="off"
                              type="url"
                              className="focus-input"
                              value={editSourceUrl}
                              onChange={(e) => setEditSourceUrl(e.target.value)}
                              required
                            />
                          </div>
                        )}
                        <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3">
                          <ColorSwatches value={editSourceColor} onChange={setEditSourceColor} />
                          <button type="submit" className="focus-btn focus-btn-primary" disabled={isBusy}>
                            Save
                          </button>
                        </div>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* RIGHT: SUBSCRIBE / IMPORT FORM */}
        <div className="focus-split-pane-right">
          <div className="focus-card p-5 space-y-4">
            <Segmented
              label="How to add a calendar"
              options={[
                { id: "url", label: "From a link" },
                { id: "file", label: "From a file" },
              ]}
              value={feedTab}
              onChange={setFeedTab}
            />

            {feedTab === "url" ? (
              <form onSubmit={(e) => void handleUrlSubscribe(e)} className="flex flex-col gap-3">
                <div className="grid grid-cols-1 gap-3">
                  <div>
                    <label htmlFor={urlNameId} className="block section-lbl mb-1">
                      Calendar name
                    </label>
                    <input
                      autoComplete="off"
                      id={urlNameId}
                      type="text"
                      required
                      className="focus-input"
                      placeholder="University Classes"
                      value={urlName}
                      onChange={(e) => setUrlName(e.target.value)}
                    />
                  </div>

                  <div>
                    <label htmlFor={urlInputId} className="block section-lbl mb-1">
                      Calendar link
                    </label>
                    <input
                      autoComplete="off"
                      id={urlInputId}
                      type="url"
                      required
                      className="focus-input text-[0.8125rem]"
                      placeholder="https://example.edu/schedule.ics"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={icalUrl}
                      onChange={(e) => setIcalUrl(e.target.value)}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <ColorSwatches value={urlColor} onChange={setUrlColor} />

                  <button type="submit" className="focus-btn focus-btn-primary" disabled={subscribing}>
                    {subscribing ? "Adding…" : "Add calendar"}
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-1 gap-3">
                  <div>
                    <label htmlFor={fileNameId} className="block section-lbl mb-1">
                      Calendar name (optional)
                    </label>
                    <input
                      autoComplete="off"
                      id={fileNameId}
                      type="text"
                      className="focus-input"
                      placeholder="Uses the name in the file"
                      value={fileName}
                      onChange={(e) => setFileName(e.target.value)}
                    />
                  </div>

                  <div>
                    <FileButton
                      inputRef={fileInputRef}
                      accept=".ics,text/calendar"
                      disabled={importingFile}
                      onChange={(e) => void handleFileChange(e)}
                    >
                      {importingFile ? "Importing…" : "Choose calendar file…"}
                    </FileButton>
                  </div>
                </div>

                <ColorSwatches value={fileColor} onChange={setFileColor} />
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
