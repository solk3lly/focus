import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { api } from "../../api";
import { DateField } from "../../components/DateField";
import { RepeatFields } from "../../components/RepeatFields";
import { SmartTimeInput } from "../../components/SmartTimeInput";
import type {
  NextUpOneOffItem,
  NextUpScheduleItem,
  RoadmapSummary,
  ScheduleKind,
  ScheduleRecord,
  ScheduleRepeat,
} from "../../types";
import type { PendingDeletes } from "../../utils/delayedDelete";
import { formatClockTime, formatError } from "../../utils/format";
import { resolveSwatchColor } from "../../utils/builtinThemes";
import { formatDay } from "../../utils/repeat";
import { movedTomorrow, type Notify } from "../../utils/toasts";
import { KindOptions, WEEKDAY_OPTIONS, type SelectedTimetableItem } from "./shared";

interface TimetableInspectorProps {
  selectedItem: SelectedTimetableItem;
  selectedRepeat: string | null;
  schedules: ScheduleRecord[];
  roadmaps: RoadmapSummary[];
  timeFormat: "12h" | "24h";
  scheduleDelete: PendingDeletes["scheduleDelete"];
  onClose: () => void;
  onReloadAll: () => Promise<void>;
  onNotify: Notify;
  onError: (message: string) => void;
}

export function TimetableInspector({
  selectedItem,
  selectedRepeat,
  schedules,
  roadmaps,
  timeFormat,
  scheduleDelete,
  onClose,
  onReloadAll,
  onNotify,
  onError,
}: TimetableInspectorProps) {
  const [editingSelected, setEditingSelected] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editKind, setEditKind] = useState<ScheduleKind>("class");
  const [editStart, setEditStart] = useState("09:00");
  const [editEnd, setEditEnd] = useState("10:00");
  const [editRoadmapId, setEditRoadmapId] = useState("");
  const [editSchedMode, setEditSchedMode] = useState<"weekday" | "date">("weekday");
  const [editSchedWeekday, setEditSchedWeekday] = useState(1);
  const [editSchedDate, setEditSchedDate] = useState("");
  const [editRepeat, setEditRepeat] = useState<ScheduleRepeat | null>(null);
  const [editTaskDate, setEditTaskDate] = useState("");
  const [editTaskTime, setEditTaskTime] = useState("");

  const editWhenId = useId();
  const editWeekdayId = useId();

  const itemIdentity = `${selectedItem.entry.itemType}:${selectedItem.entry.id}:${selectedItem.date}`;
  useEffect(() => {
    setEditingSelected(false);
  }, [itemIdentity]);

  const selectedSkipped =
    selectedItem.entry.itemType === "schedule" && selectedItem.entry.skipped;

  const startEditSelected = useCallback(() => {
    if (selectedItem.entry.itemType === "schedule") {
      const rec = schedules.find((s) => s.id === selectedItem.entry.id);
      setEditTitle(selectedItem.entry.title);
      setEditKind((selectedItem.entry.kind as ScheduleKind) || "class");
      setEditStart(selectedItem.entry.startTime);
      setEditEnd(selectedItem.entry.endTime);
      setEditRoadmapId(selectedItem.entry.roadmapId ?? "");
      setEditRepeat(rec?.repeat ?? null);
      if (rec?.date) {
        setEditSchedMode("date");
        setEditSchedDate(rec.date);
        setEditSchedWeekday(1);
      } else {
        setEditSchedMode("weekday");
        setEditSchedWeekday(rec?.dayOfWeek ?? 1);
        setEditSchedDate(selectedItem.date);
      }
      setEditingSelected(true);
    } else if (selectedItem.entry.itemType === "oneOff") {
      setEditTitle(selectedItem.entry.title);
      setEditTaskDate(selectedItem.entry.date);
      setEditTaskTime(selectedItem.entry.time ?? "");
      setEditingSelected(true);
    }
  }, [schedules, selectedItem]);

  const handleToggleSchedule = async (item: NextUpScheduleItem, date: string, done: boolean) => {
    try {
      await api.toggleScheduleCompletion(item.id, date, done);
      await onReloadAll();
    } catch (err) {
      onError(formatError(err));
    }
  };

  const handleToggleOneOff = async (item: NextUpOneOffItem, done: boolean) => {
    try {
      await api.toggleOneOffTask(item.id, done);
      await onReloadAll();
    } catch (err) {
      onError(formatError(err));
    }
  };

  const handleSkip = async (item: NextUpScheduleItem, date: string, skipped: boolean) => {
    try {
      await api.setScheduleSkipped(item.id, date, skipped);
      setEditingSelected(false);
      await onReloadAll();
      if (!skipped) return;
      onNotify(
        `Skipped "${item.title}" on ${formatDay(date)}`,
        async () => {
          await api.setScheduleSkipped(item.id, date, false);
          await onReloadAll();
        },
        { key: "skip", count: 1, text: (n) => `Skipped ${n} classes or blocks` },
      );
    } catch (err) {
      onError(formatError(err));
    }
  };

  const handleMoveOneOffTomorrow = async (item: NextUpOneOffItem) => {
    try {
      await api.moveOneOffTaskToTomorrow(item.id);
      setEditingSelected(false);
      onClose();
      await onReloadAll();
      onNotify(
        `Moved "${item.title}" to tomorrow`,
        async () => {
          await api.updateOneOffTask(item.id, { date: item.date });
          await onReloadAll();
        },
        movedTomorrow(1),
      );
    } catch (err) {
      onError(formatError(err));
    }
  };

  const handleSaveSelectedEdit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = editTitle.trim();
    if (!trimmed) return;
    try {
      if (selectedItem.entry.itemType === "schedule") {
        if (editEnd <= editStart) {
          onError("End time must be after start time.");
          return;
        }
        await api.updateSchedule(selectedItem.entry.id, {
          title: trimmed,
          kind: editKind,
          startTime: editStart,
          endTime: editEnd,
          roadmapId: editRoadmapId || null,
          ...(editSchedMode === "date"
            ? { date: editSchedDate, dayOfWeek: null, repeat: editRepeat }
            : { dayOfWeek: editSchedWeekday, date: null }),
        });
      } else if (selectedItem.entry.itemType === "oneOff") {
        await api.updateOneOffTask(selectedItem.entry.id, {
          title: trimmed,
          date: editTaskDate || undefined,
          time: editTaskTime.trim() ? editTaskTime.trim() : null,
        });
      }
      setEditingSelected(false);
      await onReloadAll();
      onNotify(`Updated "${trimmed}"`);
    } catch (err) {
      onError(formatError(err));
    }
  };

  return (
    <div
      className="focus-card p-5 mb-6 space-y-4"
      role="region"
      aria-label="Selected schedule item"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
            <span
              className="focus-swatch-dot"
              style={{
                backgroundColor:
                  selectedItem.entry.itemType === "ics"
                    ? resolveSwatchColor(selectedItem.entry.color)
                    : selectedItem.entry.itemType === "schedule" && selectedItem.entry.color
                      ? resolveSwatchColor(selectedItem.entry.color)
                      : "var(--accent)",
              }}
              aria-hidden="true"
            />
            <span>{formatDay(selectedItem.date)}</span>
            <span>&middot;</span>
            <span className="tabular-nums">
              {selectedItem.entry.itemType === "ics"
                ? selectedItem.entry.isAllDay
                  ? "All day"
                  : `${formatClockTime(selectedItem.entry.startTime, timeFormat)}–${formatClockTime(selectedItem.entry.endTime, timeFormat)}`
                : selectedItem.entry.itemType === "schedule"
                  ? `${formatClockTime(selectedItem.entry.startTime, timeFormat)}–${formatClockTime(selectedItem.entry.endTime, timeFormat)}`
                  : selectedItem.entry.time
                    ? formatClockTime(selectedItem.entry.time, timeFormat)
                    : "One-off task"}
            </span>
          </div>
          <div className="text-sm font-semibold text-[var(--ink)] break-words">
            {selectedItem.entry.title}
          </div>
          {selectedItem.entry.itemType === "ics" && (
            <div className="text-xs text-[var(--muted)] break-words">
              {selectedItem.entry.location ? `Location: ${selectedItem.entry.location} · ` : ""}
              From an imported calendar, so it can only be changed there
            </div>
          )}
          {selectedRepeat && (
            <div className="text-xs text-[var(--muted)]">
              Repeats {selectedRepeat}. Editing or deleting it changes all dates.
              {selectedSkipped && " This date is skipped."}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedItem.entry.itemType !== "ics" && (
            <>
              {!selectedSkipped && (
                <button
                  type="button"
                  className="focus-btn focus-btn-primary"
                  onClick={() => {
                    if (selectedItem.entry.itemType === "schedule") {
                      void handleToggleSchedule(
                        selectedItem.entry,
                        selectedItem.date,
                        !selectedItem.entry.done,
                      );
                    } else if (selectedItem.entry.itemType === "oneOff") {
                      void handleToggleOneOff(selectedItem.entry, !selectedItem.entry.done);
                    }
                  }}
                >
                  {selectedItem.entry.done ? "Mark incomplete" : "Mark complete"}
                </button>
              )}

              <button type="button" className="focus-btn" onClick={startEditSelected}>
                Edit
              </button>

              {selectedRepeat && selectedItem.entry.itemType === "schedule" && (
                <button
                  type="button"
                  className={`focus-btn ${selectedSkipped ? "focus-btn-primary" : ""}`}
                  onClick={() =>
                    void handleSkip(
                      selectedItem.entry as NextUpScheduleItem,
                      selectedItem.date,
                      !selectedSkipped,
                    )
                  }
                >
                  {selectedSkipped ? "Restore this date" : "Skip this date"}
                </button>
              )}

              {selectedItem.entry.itemType === "oneOff" && (
                <button
                  type="button"
                  className="focus-btn"
                  onClick={() =>
                    void handleMoveOneOffTomorrow(selectedItem.entry as NextUpOneOffItem)
                  }
                >
                  Move to tomorrow
                </button>
              )}

              <button
                type="button"
                className="focus-btn focus-btn-danger"
                onClick={() => {
                  const entry = selectedItem.entry;
                  setEditingSelected(false);
                  onClose();
                  if (entry.itemType === "schedule") {
                    scheduleDelete(`schedule:${entry.id}`, entry.title, () =>
                      api.deleteSchedule(entry.id),
                    );
                  } else if (entry.itemType === "oneOff") {
                    scheduleDelete(`oneOff:${entry.id}`, entry.title, () =>
                      api.deleteOneOffTask(entry.id),
                    );
                  }
                }}
              >
                {selectedRepeat ? "Delete all dates" : "Delete"}
              </button>
            </>
          )}

          <button
            type="button"
            className="focus-btn"
            onClick={() => {
              setEditingSelected(false);
              onClose();
            }}
          >
            Close
          </button>
        </div>
      </div>

      {editingSelected && selectedItem.entry.itemType === "schedule" && (
        <form
          onSubmit={(e) => void handleSaveSelectedEdit(e)}
          className="grid grid-cols-1 gap-3 border-t border-[var(--border)] pt-4 sm:grid-cols-6 items-end"
        >
          <div>
            <label className="block section-lbl mb-1">Kind</label>
            <select
              className="focus-input"
              value={editKind}
              onChange={(e) => setEditKind(e.target.value as ScheduleKind)}
            >
              <KindOptions />
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block section-lbl mb-1">Title</label>
            <input
              autoComplete="off"
              type="text"
              className="focus-input"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="block section-lbl mb-1">Start</label>
            <SmartTimeInput
              className="focus-input tabular-nums"
              value={editStart}
              onChange={setEditStart}
              timeFormat={timeFormat}
              required
              aria-label="Edit start time"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block section-lbl mb-1">End</label>
            <SmartTimeInput
              className="focus-input tabular-nums"
              value={editEnd}
              onChange={setEditEnd}
              timeFormat={timeFormat}
              required
              aria-label="Edit end time"
            />
          </div>
          <div className="sm:col-span-6 flex flex-wrap items-start gap-3">
            <div className="w-40">
              <label htmlFor={editWhenId} className="block section-lbl mb-1">
                When
              </label>
              <select
                id={editWhenId}
                className="focus-input"
                value={editSchedMode}
                onChange={(e) => setEditSchedMode(e.target.value as "weekday" | "date")}
              >
                <option value="weekday">Every week</option>
                <option value="date">By date</option>
              </select>
            </div>
            {editSchedMode === "weekday" ? (
              <div className="w-40">
                <label htmlFor={editWeekdayId} className="block section-lbl mb-1">
                  Weekday
                </label>
                <select
                  id={editWeekdayId}
                  className="focus-input"
                  value={editSchedWeekday}
                  onChange={(e) => setEditSchedWeekday(Number(e.target.value))}
                >
                  {WEEKDAY_OPTIONS.map((wd) => (
                    <option key={wd.value} value={wd.value}>
                      {wd.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <RepeatFields
                date={editSchedDate}
                repeat={editRepeat}
                skippedDates={schedules.find((s) => s.id === selectedItem.entry.id)?.skippedDates}
                onDateChange={setEditSchedDate}
                onRepeatChange={setEditRepeat}
              />
            )}
          </div>
          <div className="sm:col-span-2">
            <label className="block section-lbl mb-1">Roadmap (optional)</label>
            <select
              className="focus-input"
              value={editRoadmapId}
              onChange={(e) => setEditRoadmapId(e.target.value)}
            >
              <option value="">None</option>
              {roadmaps
                .filter((r) => !r.archivedAt)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="sm:col-span-4 flex items-center justify-end gap-2">
            <button type="submit" className="focus-btn focus-btn-primary">
              Save
            </button>
            <button type="button" className="focus-btn" onClick={() => setEditingSelected(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {editingSelected && selectedItem.entry.itemType === "oneOff" && (
        <form
          onSubmit={(e) => void handleSaveSelectedEdit(e)}
          className="grid grid-cols-1 gap-3 border-t border-[var(--border)] pt-4 sm:grid-cols-4 items-end"
        >
          <div className="sm:col-span-2">
            <label className="block section-lbl mb-1">Title</label>
            <input
              autoComplete="off"
              type="text"
              className="focus-input"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="block section-lbl mb-1">Date</label>
            <DateField
              value={editTaskDate}
              onChange={setEditTaskDate}
              aria-label="Edit task date"
            />
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="block section-lbl mb-1">Time</label>
              <SmartTimeInput
                className="focus-input tabular-nums"
                value={editTaskTime}
                onChange={setEditTaskTime}
                timeFormat={timeFormat}
                allowEmpty
                aria-label="Edit task time"
              />
            </div>
            <button type="submit" className="focus-btn focus-btn-primary">
              Save
            </button>
            <button type="button" className="focus-btn" onClick={() => setEditingSelected(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
