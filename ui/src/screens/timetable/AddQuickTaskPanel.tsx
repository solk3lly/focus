import { useEffect, useId, useState, type FormEvent } from "react";
import { api } from "../../api";
import { DateField } from "../../components/DateField";
import { SmartTimeInput } from "../../components/SmartTimeInput";
import { formatFullDate } from "../../utils/calendar";
import { formatClockTime, formatError } from "../../utils/format";

interface AddQuickTaskPanelProps {
  defaultDate: string;
  timeFormat: "12h" | "24h";
  onCreated: () => Promise<void>;
  onNotify: (message: string) => void;
}

export function AddQuickTaskPanel({
  defaultDate,
  timeFormat,
  onCreated,
  onNotify,
}: AddQuickTaskPanelProps) {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!date && defaultDate) {
      setDate(defaultDate);
    }
  }, [date, defaultDate]);

  const titleId = useId();
  const dateId = useId();
  const timeId = useId();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setFormError("Enter a task title.");
      return;
    }

    try {
      setFormError(null);
      setSubmitting(true);
      await api.createOneOffTask(trimmed, time || null, date || null);
      setTitle("");
      setTime("");
      await onCreated();
      onNotify(`Added task "${trimmed}"`);
    } catch (err) {
      setFormError(formatError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      aria-label="One-off task"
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
          <div>
            <label htmlFor={titleId} className="block section-lbl mb-1">
              Task
            </label>
            <input
              autoComplete="off"
              id={titleId}
              type="text"
              required
              className="focus-input"
              placeholder="e.g. Submit Problem Set 4"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setFormError(null);
              }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={dateId} className="block section-lbl mb-1">
                Date
              </label>
              <DateField id={dateId} value={date} onChange={setDate} />
            </div>

            <div>
              <label htmlFor={timeId} className="block section-lbl mb-1">
                Time (optional)
              </label>
              <SmartTimeInput
                id={timeId}
                timeFormat={timeFormat}
                allowEmpty
                className="focus-input tabular-nums"
                value={time}
                onChange={setTime}
              />
            </div>
          </div>
        </div>

        <div className="focus-split-pane-right flex flex-col justify-between gap-4">
          <div className="text-[0.8125rem] text-[var(--text-secondary)] space-y-2">
            <p>Tasks for today also show in Today&apos;s plan on Home.</p>
            <p className="text-xs">
              {date ? formatFullDate(date) : "Choose a date"}
              {time ? ` at ${formatClockTime(time, timeFormat)}` : ", any time"}
            </p>
          </div>

          <div>
            <button type="submit" className="focus-btn focus-btn-primary" disabled={submitting}>
              {submitting ? "Adding…" : "Add task"}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
