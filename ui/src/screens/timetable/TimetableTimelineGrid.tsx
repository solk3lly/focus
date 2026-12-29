import type { CSSProperties } from "react";
import type { TimetableDayColumn, TimetableDayEntry } from "../../types";
import { formatClockTime } from "../../utils/format";
import { resolveSwatchColor } from "../../utils/builtinThemes";
import type { DayTimelineLayout } from "../../utils/timetableLayout";
import {
  formatHourAxis,
  HOUR_HEIGHT_PX,
  PX_PER_MIN,
  type SelectedTimetableItem,
} from "./shared";

interface TimetableTimelineGridProps {
  visibleDays: TimetableDayColumn[];
  dayLayouts: Record<string, DayTimelineLayout>;
  hasAnyAllDay: boolean;
  timelineHours: number[];
  dayStartMins: number;
  timelineHeightPx: number;
  timelineColumns: string | undefined;
  timeFormat: "12h" | "24h";
  selectMode: boolean;
  selectedBulkKeys: Set<string>;
  selectedItem: SelectedTimetableItem | null;
  onToggleBulkKey: (bulkKey: string) => void;
  onSelectEntry: (entry: TimetableDayEntry, date: string, isCurrentlySelected: boolean) => void;
  onOpenQuickAdd: (date: string, startTime?: string) => void;
}

export function TimetableTimelineGrid({
  visibleDays,
  dayLayouts,
  hasAnyAllDay,
  timelineHours,
  dayStartMins,
  timelineHeightPx,
  timelineColumns,
  timeFormat,
  selectMode,
  selectedBulkKeys,
  selectedItem,
  onToggleBulkKey,
  onSelectEntry,
  onOpenQuickAdd,
}: TimetableTimelineGridProps) {
  return (
    <div className="focus-tt-timeline mb-4">
      <div className="focus-tt-tl-scroll">
        <div
          className="focus-tt-tl-head-row"
          style={
            timelineColumns
              ? ({ "--focus-tt-tl-cols": timelineColumns } as CSSProperties)
              : undefined
          }
        >
          <div className="focus-tt-tl-gutter-head" aria-hidden="true" />
          {visibleDays.map((col) => (
            <div
              key={col.date}
              className="focus-tt-head flex-row items-center justify-between border-inline-end border-[var(--border)] last:border-e-0"
              data-today={col.isToday}
              aria-current={col.isToday ? "date" : undefined}
            >
              <div className="flex flex-col">
                <span
                  className="focus-tt-head-weekday"
                  style={col.isToday ? { color: "var(--accent-fg)" } : undefined}
                >
                  {col.weekdayLabel}
                </span>
                <span
                  className="focus-tt-head-date"
                  style={col.isToday ? { color: "var(--accent-fg)" } : undefined}
                >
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
          ))}
        </div>

        {hasAnyAllDay && (
          <div
            className="focus-tt-tl-allday-row"
            style={
              timelineColumns
                ? ({ "--focus-tt-tl-cols": timelineColumns } as CSSProperties)
                : undefined
            }
          >
            <div className="focus-tt-tl-gutter flex items-center justify-end pe-1.5 py-1">All day</div>
            {visibleDays.map((col) => {
              const layout = dayLayouts[col.date];
              return (
                <div key={col.date} className="focus-tt-tl-allday-cell">
                  {(layout?.allDayEntries ?? []).map((entry) => {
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
                    const isDone = entry.itemType !== "ics" && entry.done;
                    return (
                      <button
                        key={`${entry.itemType}:${entry.id}:${col.date}:allday`}
                        type="button"
                        className="focus-tt-entry py-1"
                        data-done={isDone}
                        data-selected={selectMode ? isBulkSelected : isSelected}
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
                        <span className="focus-tt-entry-title truncate">{entry.title}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}

        <div
          className="focus-tt-tl-grid"
          style={
            timelineColumns
              ? ({ "--focus-tt-tl-cols": timelineColumns } as CSSProperties)
              : undefined
          }
        >
          <div className="focus-tt-tl-gutter" aria-hidden="true">
            {timelineHours.map((hr) => (
              <div
                key={hr}
                className="focus-tt-tl-hour-label tabular-nums"
                style={{ height: `${HOUR_HEIGHT_PX}px` }}
              >
                {formatHourAxis(hr, timeFormat)}
              </div>
            ))}
          </div>

          {visibleDays.map((col) => {
            const layout = dayLayouts[col.date];
            return (
              <div
                key={col.date}
                className="focus-tt-tl-day-col"
                data-today={col.isToday}
                style={{ height: `${timelineHeightPx}px` }}
              >
                {timelineHours.map((hr) => {
                  const slotTime = `${String(hr).padStart(2, "0")}:00`;
                  return (
                    <button
                      key={hr}
                      type="button"
                      className="focus-tt-tl-slot"
                      style={{ height: `${HOUR_HEIGHT_PX}px` }}
                      aria-label={`Add at ${slotTime} on ${col.weekdayLabel}`}
                      disabled={selectMode}
                      onClick={() => onOpenQuickAdd(col.date, slotTime)}
                    />
                  );
                })}

                {(layout?.timedBlocks ?? []).map((block) => {
                  const { entry } = block;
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
                  const timeLabel =
                    entry.itemType === "oneOff"
                      ? entry.time
                        ? formatClockTime(entry.time, timeFormat)
                        : "Task"
                      : `${formatClockTime(entry.startTime, timeFormat)}–${formatClockTime(entry.endTime, timeFormat)}`;

                  const topPx = Math.max(0, (block.startMins - dayStartMins) * PX_PER_MIN);
                  const heightPx = Math.max(24, (block.endMins - block.startMins) * PX_PER_MIN);
                  const widthPct = 100 / block.columnCount;
                  const leftPct = block.column * widthPct;

                  return (
                    <button
                      key={`${entry.itemType}:${entry.id}:${col.date}`}
                      type="button"
                      className="focus-tt-entry focus-tt-tl-block"
                      data-done={isDone || isSkipped}
                      data-selected={selectMode ? isBulkSelected : isSelected}
                      data-conflict={block.hasConflict ? "true" : undefined}
                      disabled={selectMode && entry.itemType === "ics"}
                      style={{
                        top: `${topPx}px`,
                        height: `${heightPx}px`,
                        left: `calc(${leftPct}% + 2px)`,
                        width: `calc(${widthPct}% - 4px)`,
                        ...(entryColor
                          ? ({ "--entry-color": resolveSwatchColor(entryColor) } as CSSProperties)
                          : {}),
                      }}
                      onClick={() => {
                        if (selectMode) {
                          onToggleBulkKey(bulkKey);
                          return;
                        }
                        onSelectEntry(entry, col.date, isSelected);
                      }}
                    >
                      <span className="focus-tt-entry-bar" aria-hidden="true" />
                      <span className="focus-tt-entry-title truncate">{entry.title}</span>
                      {heightPx >= 36 && (
                        <span className="flex items-center justify-between gap-1 text-[0.6875rem] text-[var(--muted)] tabular-nums">
                          <span className="truncate">{timeLabel}</span>
                          {isSkipped ? (
                            <span>Skipped</span>
                          ) : block.hasConflict ? (
                            <span className="focus-tt-entry-conflict">Conflict</span>
                          ) : null}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
