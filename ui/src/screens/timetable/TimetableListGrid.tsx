import type { CSSProperties } from "react";
import type { ScheduleKind, TimetableDayColumn, TimetableDayEntry } from "../../types";
import { formatClockTime } from "../../utils/format";
import { resolveSwatchColor } from "../../utils/builtinThemes";
import type { DayTimelineLayout } from "../../utils/timetableLayout";
import { KIND_LABELS, type SelectedTimetableItem } from "./shared";

interface TimetableListGridProps {
  visibleDays: TimetableDayColumn[];
  dayLayouts: Record<string, DayTimelineLayout>;
  gridTemplateColumns: string | undefined;
  hiddenKeys: ReadonlySet<string>;
  timeFormat: "12h" | "24h";
  selectMode: boolean;
  selectedBulkKeys: Set<string>;
  selectedItem: SelectedTimetableItem | null;
  onToggleBulkKey: (bulkKey: string) => void;
  onSelectEntry: (entry: TimetableDayEntry, date: string, isCurrentlySelected: boolean) => void;
  onOpenQuickAdd: (date: string) => void;
}

export function TimetableListGrid({
  visibleDays,
  dayLayouts,
  gridTemplateColumns,
  hiddenKeys,
  timeFormat,
  selectMode,
  selectedBulkKeys,
  selectedItem,
  onToggleBulkKey,
  onSelectEntry,
  onOpenQuickAdd,
}: TimetableListGridProps) {
  return (
    <div
      className="focus-tt-grid mb-4"
      style={
        gridTemplateColumns
          ? ({ "--focus-tt-cols": gridTemplateColumns } as CSSProperties)
          : undefined
      }
    >
      {visibleDays.map((col) => {
        const layout = dayLayouts[col.date];
        const conflictIds = new Set(
          (layout?.timedBlocks ?? [])
            .filter((b) => b.hasConflict)
            .map((b) => `${b.entry.itemType}:${b.entry.id}`),
        );
        const visibleEntries = col.entries.filter(
          (e) => !hiddenKeys.has(`${e.itemType}:${e.id}`),
        );

        return (
          <div key={col.date} className="focus-tt-col" data-today={col.isToday}>
            <div
              className="focus-tt-head flex-row items-center justify-between"
              aria-current={col.isToday ? "date" : undefined}
            >
              <div className="flex flex-col">
                <span className="focus-tt-head-weekday">{col.weekdayLabel}</span>
                <span className="focus-tt-head-date">
                  {col.monthLabel} {col.dayNumberLabel}
                </span>
              </div>
              {!selectMode && (
                <button
                  type="button"
                  className="focus-btn-quiet px-1.5 text-sm"
                  aria-label={`Add to ${col.weekdayLabel} ${col.date}`}
                  data-tip={`Add to ${col.weekdayLabel}`}
                  onClick={() => onOpenQuickAdd(col.date)}
                >
                  +
                </button>
              )}
            </div>

            <div className="focus-tt-body">
              {visibleEntries.length === 0 ? (
                <p className="text-[0.8125rem] text-[var(--text-secondary)] py-2">Open day</p>
              ) : (
                visibleEntries.map((entry) => {
                  const bulkKey = `${entry.itemType}:${entry.id}`;
                  const isBulkSelected = selectedBulkKeys.has(bulkKey);
                  const isSelected =
                    selectedItem?.date === col.date &&
                    selectedItem.entry.itemType === entry.itemType &&
                    selectedItem.entry.id === entry.id;
                  const entryColor =
                    entry.itemType === "ics"
                      ? entry.color
                      : entry.itemType === "schedule" && entry.color
                        ? entry.color
                        : undefined;
                  const isSkipped = entry.itemType === "schedule" && entry.skipped;
                  const isDone = entry.itemType !== "ics" && entry.done;
                  const hasConflict = conflictIds.has(bulkKey);
                  const timeLabel =
                    entry.itemType === "ics"
                      ? entry.isAllDay
                        ? "All day"
                        : `${formatClockTime(entry.startTime, timeFormat)}–${formatClockTime(entry.endTime, timeFormat)}`
                      : entry.itemType === "schedule"
                        ? `${formatClockTime(entry.startTime, timeFormat)}–${formatClockTime(entry.endTime, timeFormat)}`
                        : entry.time
                          ? formatClockTime(entry.time, timeFormat)
                          : "Task";
                  const metaTag =
                    entry.itemType === "ics"
                      ? null
                      : entry.itemType === "oneOff"
                        ? "One-off"
                        : entry.skipped
                          ? "Skipped"
                          : (entry.roadmapName ??
                            KIND_LABELS[(entry.kind as ScheduleKind) ?? "class"] ??
                            entry.kind);

                  return (
                    <button
                      key={`${entry.itemType}:${entry.id}:${col.date}`}
                      type="button"
                      className="focus-tt-entry"
                      data-done={isDone || isSkipped}
                      data-selected={selectMode ? isBulkSelected : isSelected}
                      data-conflict={hasConflict ? "true" : undefined}
                      // Imported calendar events cannot be deleted here.
                      disabled={selectMode && entry.itemType === "ics"}
                      style={
                        entryColor
                          ? ({ "--entry-color": resolveSwatchColor(entryColor) } as CSSProperties)
                          : undefined
                      }
                      onClick={() => {
                        if (selectMode) {
                          onToggleBulkKey(bulkKey);
                          return;
                        }
                        onSelectEntry(entry, col.date, isSelected);
                      }}
                    >
                      <span className="focus-tt-entry-bar" aria-hidden="true" />
                      <span className="focus-tt-entry-title">{entry.title}</span>
                      <span className="flex flex-wrap items-center justify-between gap-1 text-[0.75rem] text-[var(--muted)] tabular-nums">
                        <span>{timeLabel}</span>
                        {hasConflict ? (
                          <span className="focus-tt-entry-conflict">Conflict</span>
                        ) : (
                          metaTag && <span>{metaTag}</span>
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
