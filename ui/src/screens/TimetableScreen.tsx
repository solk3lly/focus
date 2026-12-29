import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api } from "../api";
import { ConfirmButton } from "../components/ConfirmButton";
import { Segmented } from "../components/Segmented";
import { SelectionControls } from "../components/SelectionControls";
import { SmartTimeInput } from "../components/SmartTimeInput";
import type {
  RoadmapSummary,
  ScheduleKind,
  ScheduleRecord,
  SettingsRecord,
  TimetableDayEntry,
  TimetableWeekView,
} from "../types";
import type { PendingDeletes } from "../utils/delayedDelete";
import { formatError } from "../utils/format";
import { describeRepeat, formatDay } from "../utils/repeat";
import { computeDayTimelineLayout, type DayTimelineLayout } from "../utils/timetableLayout";
import type { Notify } from "../utils/toasts";
import { AddQuickTaskPanel } from "./timetable/AddQuickTaskPanel";
import { AddRoutinePanel } from "./timetable/AddRoutinePanel";
import { CalendarSourcesPanel } from "./timetable/CalendarSourcesPanel";
import {
  addOneHour,
  HOUR_HEIGHT_PX,
  KindOptions,
  type SelectedTimetableItem,
} from "./timetable/shared";
import { TimetableInspector } from "./timetable/TimetableInspector";
import { TimetableListGrid } from "./timetable/TimetableListGrid";
import { TimetableTimelineGrid } from "./timetable/TimetableTimelineGrid";

interface TimetableScreenProps {
  pendingDeletes: PendingDeletes;
  settings: SettingsRecord | null;
  roadmaps: RoadmapSummary[];
  refreshSignal?: number;
  onDataChanged: () => Promise<void>;
  onNotify: Notify;
  onError: (message: string) => void;
}

export function TimetableScreen({
  pendingDeletes,
  settings,
  roadmaps,
  refreshSignal = 0,
  onDataChanged,
  onNotify,
  onError,
}: TimetableScreenProps) {
  const [ttTab, setTtTab] = useState<"schedule" | "add" | "feeds">("schedule");
  const [viewMode, setViewMode] = useState<"timeline" | "list">(() => {
    try {
      const saved = localStorage.getItem("focus_tt_view");
      return saved === "list" ? "list" : "timeline";
    } catch {
      return "timeline";
    }
  });
  const [dayRange, setDayRange] = useState<"7" | "5">("7");
  const [addKind, setAddKind] = useState<"routine" | "task">("routine");
  const [addDefaultDate, setAddDefaultDate] = useState<string | null>(null);
  const [weekOffset, setWeekOffset] = useState(0);
  const [weekView, setWeekView] = useState<TimetableWeekView | null>(null);
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [exportingIcs, setExportingIcs] = useState(false);
  const [selectedItem, setSelectedItem] = useState<SelectedTimetableItem | null>(null);

  // In-place Quick Add panel directly on Schedule tab
  const [quickAdd, setQuickAdd] = useState<{
    date: string;
    mode: "task" | "routine";
    title: string;
    kind: ScheduleKind;
    startTime: string;
    endTime: string;
    submitting: boolean;
  } | null>(null);

  const changeViewMode = (next: "timeline" | "list") => {
    setViewMode(next);
    try {
      localStorage.setItem("focus_tt_view", next);
    } catch {
      // Ignore storage errors.
    }
  };

  // Bulk select mode
  const [selectMode, setSelectMode] = useState(false);
  const [selectedBulkKeys, setSelectedBulkKeys] = useState<Set<string>>(() => new Set());

  const { hiddenKeys, scheduleDelete } = pendingDeletes;

  const weekOffsetRef = useRef(weekOffset);
  weekOffsetRef.current = weekOffset;
  const loadSeqRef = useRef(0);

  /** Loads the week being shown. Only the latest request counts, whatever order answers come in. */
  const loadWeek = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      setLoading(true);
      const [data, allSchedules] = await Promise.all([
        api.getTimetableWeek(weekOffsetRef.current),
        api.listSchedules(),
      ]);
      if (seq !== loadSeqRef.current) return;
      setWeekView(data);
      setSchedules(allSchedules);
      setSelectedItem((prev) => {
        if (!prev) return null;
        const day = data.days.find((d) => d.date === prev.date);
        const refreshed = day?.entries.find(
          (e) => e.itemType === prev.entry.itemType && e.id === prev.entry.id,
        );
        return refreshed ? { entry: refreshed, date: prev.date } : null;
      });
    } catch (err) {
      if (seq === loadSeqRef.current) onError(formatError(err));
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void loadWeek();
  }, [loadWeek, refreshSignal, weekOffset]);

  const reloadAll = useCallback(async () => {
    await Promise.all([loadWeek(), onDataChanged()]);
  }, [loadWeek, onDataChanged]);

  const timeFormat = weekView?.timeFormat ?? settings?.timeFormat ?? "24h";

  const handleBulkDeleteSelected = async () => {
    const scheduleIds: string[] = [];
    const oneOffIds: string[] = [];
    for (const key of selectedBulkKeys) {
      const [kind, id] = key.split(":");
      if (kind === "schedule" && id) scheduleIds.push(id);
      if (kind === "oneOff" && id) oneOffIds.push(id);
    }
    if (scheduleIds.length === 0 && oneOffIds.length === 0) return;
    try {
      const count = await api.bulkDeleteTimetableItems(scheduleIds, oneOffIds);
      setSelectedBulkKeys(new Set());
      setSelectMode(false);
      setSelectedItem(null);
      await reloadAll();
      onNotify(`Deleted ${count} timetable item${count === 1 ? "" : "s"}.`);
    } catch (err) {
      onError(formatError(err));
    }
  };

  /** How a timetable entry repeats, or null if it has a single date. */
  const repeatOf = (key: string): string | null => {
    const routine = schedules.find((s) => `schedule:${s.id}` === key);
    if (!routine) return null;
    if (routine.date === null) return "every week";
    return routine.repeat ? describeRepeat(routine.repeat) : null;
  };
  const selectedRepeat =
    selectedItem && repeatOf(`${selectedItem.entry.itemType}:${selectedItem.entry.id}`);

  const handleExportIcs = async () => {
    if (exportingIcs) return;
    try {
      setExportingIcs(true);
      const ics = await api.exportTimetableIcs();
      const stamp = weekView?.todayDate ?? "timetable";
      const savedPath = await api.saveIcsFile(`focus-timetable-${stamp}.ics`, ics);
      if (savedPath) {
        onNotify(`Exported timetable to ${savedPath}`);
      }
    } catch (err) {
      onError(formatError(err));
    } finally {
      setExportingIcs(false);
    }
  };

  const openQuickAdd = (date: string, startTime?: string) => {
    const start = startTime ?? "09:00";
    setQuickAdd({
      date,
      mode: startTime ? "routine" : "task",
      title: "",
      kind: "study",
      startTime: start,
      endTime: addOneHour(start),
      submitting: false,
    });
  };

  const handleQuickAddSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!quickAdd || quickAdd.submitting) return;
    const title = quickAdd.title.trim();
    if (!title) return;
    setQuickAdd((prev) => (prev ? { ...prev, submitting: true } : null));
    try {
      if (quickAdd.mode === "task") {
        await api.createOneOffTask(
          title,
          quickAdd.startTime.trim() ? quickAdd.startTime.trim() : null,
          quickAdd.date,
        );
      } else {
        if (quickAdd.endTime <= quickAdd.startTime) {
          onError("End time must be after start time.");
          setQuickAdd((prev) => (prev ? { ...prev, submitting: false } : null));
          return;
        }
        await api.createSchedule({
          title,
          kind: quickAdd.kind,
          daysOfWeek: [],
          date: quickAdd.date,
          startTime: quickAdd.startTime,
          endTime: quickAdd.endTime,
        });
      }
      setQuickAdd(null);
      await reloadAll();
      onNotify(`Added "${title}"`);
    } catch (err) {
      onError(formatError(err));
      setQuickAdd((prev) => (prev ? { ...prev, submitting: false } : null));
    }
  };

  const toggleBulkKey = (bulkKey: string) => {
    setSelectedBulkKeys((prev) => {
      const next = new Set(prev);
      if (next.has(bulkKey)) next.delete(bulkKey);
      else next.add(bulkKey);
      return next;
    });
  };

  const handleSelectEntry = (
    entry: TimetableDayEntry,
    date: string,
    isCurrentlySelected: boolean,
  ) => {
    setSelectedItem(isCurrentlySelected ? null : { entry, date });
  };

  const headingId = useId();
  const quickTitleId = useId();
  const visibleDays =
    weekView?.days.filter((col) => {
      // In many countries Sunday is a school day, so a day with something on it always shows.
      if (dayRange === "7" || col.entries.length > 0) return true;
      const dow = new Date(`${col.date}T12:00:00Z`).getUTCDay();
      return dow !== 0 && dow !== 6;
    }) ?? [];

  const dayLayouts: Record<string, DayTimelineLayout> = {};
  let weekConflictCount = 0;
  let hasAnyAllDay = false;
  let earliestHour = 6;
  let latestHour = 23;
  for (const col of visibleDays) {
    const visibleEntries = col.entries.filter((e) => !hiddenKeys.has(`${e.itemType}:${e.id}`));
    const layout = computeDayTimelineLayout(visibleEntries);
    dayLayouts[col.date] = layout;
    weekConflictCount += layout.conflictCount;
    if (layout.allDayEntries.length > 0) hasAnyAllDay = true;
    for (const block of layout.timedBlocks) {
      earliestHour = Math.min(earliestHour, Math.floor(block.startMins / 60));
      latestHour = Math.max(latestHour, Math.ceil(block.endMins / 60));
    }
  }
  const timelineHours = Array.from(
    { length: Math.max(1, latestHour - earliestHour) },
    (_, i) => earliestHour + i,
  );
  const dayStartMins = earliestHour * 60;
  const timelineHeightPx = timelineHours.length * HOUR_HEIGHT_PX;

  const gridTemplateColumns =
    visibleDays.length > 0
      ? visibleDays
          .map((col) => (col.entries.length === 0 ? "minmax(96px, 0.55fr)" : "minmax(0, 1fr)"))
          .join(" ")
      : undefined;
  const timelineColumns =
    visibleDays.length > 0 ? visibleDays.map(() => "minmax(110px, 1fr)").join(" ") : undefined;

  return (
    <section className="focus-screen-fit" aria-labelledby={headingId}>
      <header className="flex flex-wrap items-end justify-between gap-4 pb-3">
        <div>
          <h1 id={headingId} className="focus-page-title">
            Timetable
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-[0.8125rem] text-[var(--text-secondary)]">
            <span>
              {ttTab === "schedule" && selectMode
                ? "Click blocks to select them"
                : weekView
                  ? `${weekView.rangeLabel} · ${weekView.timezone}`
                  : "Loading schedule…"}
            </span>
            {ttTab === "schedule" && weekConflictCount > 0 && (
              <span className="text-[0.75rem] font-medium text-[var(--amber)] tabular-nums">
                · {weekConflictCount} conflict{weekConflictCount === 1 ? "" : "s"}
              </span>
            )}
          </p>
        </div>

        {ttTab === "schedule" && (
          <div
            className="ml-auto flex flex-wrap items-center justify-end gap-2"
            role="group"
            aria-label="Week navigation"
          >
            {!selectMode && (
              <>
                <Segmented
                  label="Schedule layout"
                  options={[
                    { id: "timeline", label: "Timeline" },
                    { id: "list", label: "List" },
                  ]}
                  value={viewMode}
                  onChange={changeViewMode}
                />
                <Segmented
                  label="Days to show"
                  options={[
                    { id: "7", label: "7 days" },
                    {
                      id: "5",
                      label: "5 days",
                      tip: "Hides Saturday and Sunday when they are empty",
                    },
                  ]}
                  value={dayRange}
                  onChange={setDayRange}
                />
                <button
                  type="button"
                  className="focus-btn"
                  disabled={exportingIcs}
                  onClick={() => void handleExportIcs()}
                >
                  {exportingIcs ? "Exporting…" : "Export .ics"}
                </button>
              </>
            )}

            <button
              type="button"
              className="focus-btn"
              onClick={() => setWeekOffset((prev) => prev - 1)}
            >
              &larr; Prev
            </button>
            <button
              type="button"
              className="focus-btn"
              disabled={weekOffset === 0}
              onClick={() => setWeekOffset(0)}
            >
              Today
            </button>
            <button
              type="button"
              className="focus-btn"
              onClick={() => setWeekOffset((prev) => prev + 1)}
            >
              Next &rarr;
            </button>
            <SelectionControls
              active={selectMode}
              onActiveChange={(next) => {
                setSelectMode(next);
                setSelectedBulkKeys(new Set());
              }}
              count={selectedBulkKeys.size}
            >
              <ConfirmButton
                className="min-w-[6.5rem]"
                label="Delete"
                confirmLabel={`Delete ${selectedBulkKeys.size}?`}
                confirmDetail={
                  [...selectedBulkKeys].some((key) => repeatOf(key))
                    ? "Repeating blocks are removed from every date."
                    : undefined
                }
                disabled={selectedBulkKeys.size === 0}
                onConfirm={() => void handleBulkDeleteSelected()}
              />
            </SelectionControls>
          </div>
        )}
      </header>

      <div
        role="tablist"
        aria-label="Timetable views"
        className="focus-mode-bar mb-4"
        onKeyDown={(e) => {
          const tabs = ["schedule", "add", "feeds"] as const;
          const idx = tabs.indexOf(ttTab);
          if (e.key === "ArrowRight") {
            e.preventDefault();
            setTtTab(tabs[(idx + 1) % tabs.length]);
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            setTtTab(tabs[(idx - 1 + tabs.length) % tabs.length]);
          } else if (e.key === "Home") {
            e.preventDefault();
            setTtTab(tabs[0]);
          } else if (e.key === "End") {
            e.preventDefault();
            setTtTab(tabs[tabs.length - 1]);
          }
        }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={ttTab === "schedule"}
          className="focus-mode-tab"
          onClick={() => setTtTab("schedule")}
        >
          Schedule
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={ttTab === "add"}
          className="focus-mode-tab"
          onClick={() => setTtTab("add")}
        >
          Add
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={ttTab === "feeds"}
          className="focus-mode-tab"
          onClick={() => setTtTab("feeds")}
        >
          Calendars
        </button>
      </div>

      {ttTab === "schedule" && (
        <>
          {quickAdd && (
            <form
              onSubmit={(e) => void handleQuickAddSubmit(e)}
              className="focus-card mb-3 p-3.5 flex flex-wrap items-end gap-2.5"
              aria-label="Quick add timetable item"
            >
              <Segmented
                small
                label="Quick add type"
                options={[
                  { id: "task", label: "Task" },
                  { id: "routine", label: "Routine" },
                ]}
                value={quickAdd.mode}
                onChange={(mode) => setQuickAdd((prev) => (prev ? { ...prev, mode } : null))}
              />
              <div className="flex-1 min-w-[160px]">
                <label htmlFor={quickTitleId} className="block section-lbl mb-1">
                  Quick title
                </label>
                <input
                  id={quickTitleId}
                  autoFocus
                  autoComplete="off"
                  type="text"
                  className="focus-input"
                  placeholder={`Add to ${formatDay(quickAdd.date)}…`}
                  value={quickAdd.title}
                  onChange={(e) =>
                    setQuickAdd((prev) => (prev ? { ...prev, title: e.target.value } : null))
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setQuickAdd(null);
                  }}
                  required
                />
              </div>
              {quickAdd.mode === "routine" && (
                <div>
                  <label className="block section-lbl mb-1">Type</label>
                  <select
                    className="focus-input"
                    value={quickAdd.kind}
                    onChange={(e) =>
                      setQuickAdd((prev) =>
                        prev ? { ...prev, kind: e.target.value as ScheduleKind } : null,
                      )
                    }
                  >
                    <KindOptions />
                  </select>
                </div>
              )}
              <div>
                <label className="block section-lbl mb-1">
                  {quickAdd.mode === "task" ? "Time (optional)" : "Start"}
                </label>
                <SmartTimeInput
                  compact
                  timeFormat={timeFormat}
                  allowEmpty={quickAdd.mode === "task"}
                  value={quickAdd.startTime}
                  onChange={(startTime) =>
                    setQuickAdd((prev) => (prev ? { ...prev, startTime } : null))
                  }
                  aria-label="Quick start time"
                />
              </div>
              {quickAdd.mode === "routine" && (
                <div>
                  <label className="block section-lbl mb-1">End</label>
                  <SmartTimeInput
                    compact
                    timeFormat={timeFormat}
                    value={quickAdd.endTime}
                    onChange={(endTime) =>
                      setQuickAdd((prev) => (prev ? { ...prev, endTime } : null))
                    }
                    aria-label="Quick end time"
                  />
                </div>
              )}
              <div className="flex items-center gap-1.5">
                <button
                  type="submit"
                  className="focus-btn focus-btn-primary"
                  disabled={quickAdd.submitting}
                >
                  {quickAdd.submitting ? "Adding…" : "Add item"}
                </button>
                <button
                  type="button"
                  className="focus-btn-quiet text-xs"
                  onClick={() => {
                    setAddDefaultDate(quickAdd.date);
                    setAddKind(quickAdd.mode === "routine" ? "routine" : "task");
                    setQuickAdd(null);
                    setTtTab("add");
                  }}
                >
                  More options →
                </button>
                <button
                  type="button"
                  className="focus-btn-quiet"
                  aria-label="Close quick add"
                  onClick={() => setQuickAdd(null)}
                >
                  ×
                </button>
              </div>
            </form>
          )}

          {loading && !weekView ? (
            <div className="focus-empty-block text-[0.875rem] text-[var(--text-secondary)]">
              Loading timetable…
            </div>
          ) : weekView && viewMode === "timeline" ? (
            <TimetableTimelineGrid
              visibleDays={visibleDays}
              dayLayouts={dayLayouts}
              hasAnyAllDay={hasAnyAllDay}
              timelineHours={timelineHours}
              dayStartMins={dayStartMins}
              timelineHeightPx={timelineHeightPx}
              timelineColumns={timelineColumns}
              timeFormat={timeFormat}
              selectMode={selectMode}
              selectedBulkKeys={selectedBulkKeys}
              selectedItem={selectedItem}
              onToggleBulkKey={toggleBulkKey}
              onSelectEntry={handleSelectEntry}
              onOpenQuickAdd={openQuickAdd}
            />
          ) : weekView ? (
            <TimetableListGrid
              visibleDays={visibleDays}
              dayLayouts={dayLayouts}
              gridTemplateColumns={gridTemplateColumns}
              hiddenKeys={hiddenKeys}
              timeFormat={timeFormat}
              selectMode={selectMode}
              selectedBulkKeys={selectedBulkKeys}
              selectedItem={selectedItem}
              onToggleBulkKey={toggleBulkKey}
              onSelectEntry={handleSelectEntry}
              onOpenQuickAdd={openQuickAdd}
            />
          ) : null}

          {selectedItem &&
            !hiddenKeys.has(`${selectedItem.entry.itemType}:${selectedItem.entry.id}`) && (
              <TimetableInspector
                selectedItem={selectedItem}
                selectedRepeat={selectedRepeat}
                schedules={schedules}
                roadmaps={roadmaps}
                timeFormat={timeFormat}
                scheduleDelete={scheduleDelete}
                onClose={() => setSelectedItem(null)}
                onReloadAll={reloadAll}
                onNotify={onNotify}
                onError={onError}
              />
            )}
        </>
      )}

      {ttTab === "add" && (
        <div className="focus-screen-scroll-pane">
          <div className="mb-5">
            <Segmented
              label="What to add"
              options={[
                { id: "routine", label: "Routine" },
                { id: "task", label: "One-off task" },
              ]}
              value={addKind}
              onChange={setAddKind}
            />
          </div>

          {addKind === "routine" ? (
            <AddRoutinePanel
              roadmaps={roadmaps.filter((rm) => !rm.archivedAt)}
              defaultDate={addDefaultDate ?? weekView?.todayDate ?? ""}
              timeFormat={timeFormat}
              onCreated={async () => {
                setAddDefaultDate(null);
                await reloadAll();
                setTtTab("schedule");
              }}
              onNotify={onNotify}
            />
          ) : (
            <AddQuickTaskPanel
              defaultDate={addDefaultDate ?? weekView?.todayDate ?? ""}
              timeFormat={timeFormat}
              onCreated={async () => {
                setAddDefaultDate(null);
                await reloadAll();
                setTtTab("schedule");
              }}
              onNotify={onNotify}
            />
          )}
        </div>
      )}

      {ttTab === "feeds" && (
        <div className="focus-screen-scroll-pane">
          <CalendarSourcesPanel
            sources={weekView?.sources ?? []}
            timeFormat={timeFormat}
            timezone={weekView?.timezone ?? settings?.timezone ?? "UTC"}
            onUpdated={reloadAll}
            onNotify={onNotify}
            onError={onError}
          />
        </div>
      )}
    </section>
  );
}
