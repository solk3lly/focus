import { useEffect, useId, useState, type FormEvent } from "react";
import { api } from "../../api";
import { ColorSwatches } from "../../components/ColorSwatches";
import { RepeatFields } from "../../components/RepeatFields";
import { Segmented } from "../../components/Segmented";
import { SmartTimeInput } from "../../components/SmartTimeInput";
import {
  CURATED_SWATCHES,
  type RoadmapSummary,
  type ScheduleKind,
  type ScheduleRepeat,
} from "../../types";
import { formatError } from "../../utils/format";
import { KindOptions, WEEKDAY_OPTIONS } from "./shared";

interface AddRoutinePanelProps {
  roadmaps: RoadmapSummary[];
  defaultDate: string;
  timeFormat: "12h" | "24h";
  onCreated: () => Promise<void>;
  onNotify: (message: string) => void;
}

export function AddRoutinePanel({
  roadmaps,
  defaultDate,
  timeFormat,
  onCreated,
  onNotify,
}: AddRoutinePanelProps) {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<ScheduleKind>("study");
  const [scheduleMode, setScheduleMode] = useState<"weekly" | "date">("weekly");
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([1, 3, 5]);
  const [specificDate, setSpecificDate] = useState(defaultDate);
  const [repeat, setRepeat] = useState<ScheduleRepeat | null>(null);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [roadmapId, setRoadmapId] = useState("");
  const [color, setColor] = useState<string>(CURATED_SWATCHES[0].hex);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!specificDate && defaultDate) {
      setSpecificDate(defaultDate);
    }
  }, [defaultDate, specificDate]);

  const titleId = useId();
  const kindId = useId();
  const startId = useId();
  const endId = useId();
  const roadmapSelectId = useId();

  function toggleWeekday(day: number) {
    setFormError(null);
    setDaysOfWeek((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b),
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setFormError("Enter a routine title.");
      return;
    }
    if (scheduleMode === "weekly" && daysOfWeek.length === 0) {
      setFormError("Select at least one weekday.");
      return;
    }
    if (scheduleMode === "date" && !specificDate) {
      setFormError("Choose a date.");
      return;
    }
    if (endTime <= startTime) {
      setFormError("End time must be after start time.");
      return;
    }

    try {
      setFormError(null);
      setSubmitting(true);
      await api.createSchedule({
        title: trimmed,
        kind,
        daysOfWeek: scheduleMode === "weekly" ? daysOfWeek : [],
        date: scheduleMode === "date" ? specificDate : null,
        repeat: scheduleMode === "date" ? repeat : null,
        startTime,
        endTime,
        roadmapId: roadmapId || null,
        color: roadmapId ? null : color,
      });
      setTitle("");
      await onCreated();
      onNotify(`Added routine "${trimmed}"`);
    } catch (err) {
      setFormError(formatError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      aria-label="Add routine or class"
      onSubmit={(e) => void handleSubmit(e)}
      className="focus-card p-5 flex flex-col gap-5"
    >
      {formError && (
        <div role="alert" className="focus-banner-error text-[0.8125rem]">
          {formError}
        </div>
      )}

      <div className="focus-split-2col">
        <div className="flex flex-col gap-4 min-w-0">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor={kindId} className="block section-lbl mb-1">
                Kind
              </label>
              <select
                id={kindId}
                className="focus-input"
                value={kind}
                onChange={(e) => setKind(e.target.value as ScheduleKind)}
              >
                <KindOptions />
              </select>
              <p className="mt-1 text-[0.8125rem] text-[var(--text-secondary)]">
                {kind === "class" || kind === "event"
                  ? "Shown under Schedule on Home."
                  : "Shown under Tasks on Home, to tick off."}
              </p>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor={titleId} className="block section-lbl mb-1">
                Title
              </label>
              <input
                autoComplete="off"
                id={titleId}
                type="text"
                required
                className="focus-input"
                placeholder="e.g. Algorithms Lecture"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setFormError(null);
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor={startId} className="block section-lbl mb-1">
                Start
              </label>
              <SmartTimeInput
                id={startId}
                required
                timeFormat={timeFormat}
                className="focus-input tabular-nums"
                value={startTime}
                onChange={setStartTime}
              />
            </div>

            <div>
              <label htmlFor={endId} className="block section-lbl mb-1">
                End
              </label>
              <SmartTimeInput
                id={endId}
                required
                timeFormat={timeFormat}
                className="focus-input tabular-nums"
                value={endTime}
                onChange={setEndTime}
              />
            </div>

            <div>
              <label htmlFor={roadmapSelectId} className="block section-lbl mb-1">
                Roadmap (optional)
              </label>
              <select
                id={roadmapSelectId}
                className="focus-input"
                value={roadmapId}
                onChange={(e) => setRoadmapId(e.target.value)}
              >
                <option value="">None</option>
                {roadmaps.map((rm) => (
                  <option key={rm.id} value={rm.id}>
                    {rm.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="focus-split-pane-right flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <div>
              <Segmented
                label="When"
                options={[
                  { id: "weekly", label: "Every week" },
                  { id: "date", label: "By date" },
                ]}
                value={scheduleMode}
                onChange={setScheduleMode}
              />
            </div>

            {scheduleMode === "weekly" ? (
              <div className="flex flex-wrap gap-1.5 pt-1" role="group" aria-label="Weekdays">
                {WEEKDAY_OPTIONS.map((wd) => {
                  const active = daysOfWeek.includes(wd.value);
                  return (
                    <button
                      key={wd.value}
                      type="button"
                      className="focus-tt-day-toggle"
                      aria-pressed={active}
                      onClick={() => toggleWeekday(wd.value)}
                    >
                      {wd.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="pt-1">
                <RepeatFields
                  date={specificDate}
                  repeat={repeat}
                  onDateChange={setSpecificDate}
                  onRepeatChange={setRepeat}
                />
              </div>
            )}
          </div>

          {!roadmapId && (
            <div>
              <span className="block section-lbl mb-1">Color</span>
              <ColorSwatches value={color} onChange={setColor} />
            </div>
          )}

          <div>
            <button type="submit" className="focus-btn focus-btn-primary" disabled={submitting}>
              {submitting ? "Saving…" : "Add routine"}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
