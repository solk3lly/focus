import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api } from "../api";
import type {
  AppScreen,
  GlobalSearchResult,
  NextUpTopicItem,
  RoadmapSummary,
  TimerMode,
  TimerSyncPayload,
} from "../types";
import { todayIso } from "../utils/calendar";
import { parseQuickAddTask } from "../utils/quickAdd";
import { openExternalLink } from "../utils/runtime";

type PaletteGroup =
  | "Quick add"
  | "Screens"
  | "Timer"
  | "Notes & Scratchpads"
  | "Resources"
  | "Roadmaps"
  | "Topics"
  | "Tasks & Timetable"
  | "Sessions";

interface PaletteAction {
  id: string;
  group: PaletteGroup;
  label: string;
  hint: string;
  snippet?: string | null;
  secondaryLabel?: string;
  run: () => unknown;
  runSecondary?: () => unknown;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onSelectScreen: (screen: AppScreen) => void;
  onOpenRoadmap: (roadmapId: string) => void;
  onOpenRoadmapNotes?: (roadmapId: string) => void;
  onOpenTopicNotes?: (roadmapId: string, topicId: string) => void;
  roadmaps: RoadmapSummary[];
  /** The topics to list before anything is typed. */
  availableTopics: NextUpTopicItem[];
  /** The topics to search locally. */
  allTopics: NextUpTopicItem[];
  todayDate?: string;
  timer: TimerSyncPayload | null;
  timerIncrementMins?: number;
  onStartOrPauseTimer: () => void;
  onStopTimer: () => void;
  onSetTimerMode?: (mode: TimerMode) => void;
  onSkipBreak?: () => void;
  onAddTime?: (mins: number) => void;
  onEnterFullscreen?: () => void;
  onOpenFloat?: () => void;
  onSyncBackupsNow?: () => void;
  theme?: "light" | "dark";
  nextThemeLabel?: string;
  onToggleTheme?: () => void;
  onOpenAppearance?: () => void;
  onFocusTopic: (topic: NextUpTopicItem) => void;
  onAddQuickTask: (title: string, time?: string | null, date?: string | null) => Promise<unknown>;
}

const GROUP_ORDER: PaletteGroup[] = [
  "Quick add",
  "Screens",
  "Timer",
  "Notes & Scratchpads",
  "Resources",
  "Roadmaps",
  "Topics",
  "Tasks & Timetable",
  "Sessions",
];

export function CommandPalette({
  open,
  onClose,
  onSelectScreen,
  onOpenRoadmap,
  onOpenRoadmapNotes,
  onOpenTopicNotes,
  roadmaps,
  availableTopics,
  allTopics,
  todayDate,
  timer,
  timerIncrementMins = 10,
  onStartOrPauseTimer,
  onStopTimer,
  onSetTimerMode,
  onSkipBreak,
  onAddTime,
  onEnterFullscreen,
  onOpenFloat,
  onSyncBackupsNow,
  theme,
  nextThemeLabel,
  onToggleTheme,
  onOpenAppearance,
  onFocusTopic,
  onAddQuickTask,
}: CommandPaletteProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const inputId = useId();
  const titleId = useId();
  const listboxId = useId();
  const optionPrefix = useId();
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [remoteResults, setRemoteResults] = useState<GlobalSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const searchSeqRef = useRef(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      setQuery("");
      setSelectedIndex(0);
      setRemoteResults([]);
      setSearching(false);
      dialog.showModal();
      inputRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Debounced SQLite FTS5 global search across notes, scratchpads, resources, archived items, tasks, schedules & sessions.
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    const lower = trimmed.toLowerCase();
    if (trimmed.length < 2 || lower.startsWith("add ")) {
      searchSeqRef.current += 1;
      setRemoteResults([]);
      setSearching(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    setSearching(true);
    const handle = window.setTimeout(() => {
      void api
        .globalSearch(trimmed, 30)
        .then((hits) => {
          if (seq === searchSeqRef.current) {
            setRemoteResults(Array.isArray(hits) ? hits : []);
            setSearching(false);
          }
        })
        .catch(() => {
          if (seq === searchSeqRef.current) {
            setRemoteResults([]);
            setSearching(false);
          }
        });
    }, 140);

    return () => {
      window.clearTimeout(handle);
    };
  }, [open, query]);

  // Light-dismiss fallback when `closedby="any"` is unavailable.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  const actions = useMemo(() => {
    const trimmed = query.trim();
    const lower = trimmed.toLowerCase();
    const list: PaletteAction[] = [];

    if (lower.startsWith("add ") && trimmed.length > 4) {
      const rawBody = trimmed.slice(4).trim();
      const baseDate = todayDate ?? todayIso();
      const parsed = parseQuickAddTask(rawBody, baseDate);
      const dateLabel =
        !parsed.date || parsed.date === baseDate ? "Today" : parsed.date;
      const hintParts = [dateLabel];
      if (parsed.time) hintParts.push(parsed.time);
      list.push({
        id: "quick-add-task",
        group: "Quick add",
        label: `Add task "${parsed.title}"`,
        hint: hintParts.join(" · "),
        run: () => onAddQuickTask(parsed.title, parsed.time, parsed.date),
      });
    }

    const staticActions: PaletteAction[] = [
      { id: "nav-today", group: "Screens", label: "Go to Today", hint: "Screen", run: () => onSelectScreen("today") },
      { id: "nav-roadmaps", group: "Screens", label: "Go to Roadmaps", hint: "Screen", run: () => onSelectScreen("roadmaps") },
      { id: "nav-timetable", group: "Screens", label: "Go to Timetable", hint: "Screen", run: () => onSelectScreen("timetable") },
      { id: "nav-analytics", group: "Screens", label: "Go to Analytics", hint: "Screen", run: () => onSelectScreen("analytics") },
      { id: "nav-logs", group: "Screens", label: "Go to Logs", hint: "Screen", run: () => onSelectScreen("logs") },
      { id: "nav-settings", group: "Screens", label: "Go to Settings", hint: "Screen", run: () => onSelectScreen("settings") },
      {
        id: "timer-toggle",
        group: "Timer",
        label: timer?.isRunning ? "Pause active timer" : "Start / Resume timer",
        hint: "Timer",
        run: onStartOrPauseTimer,
      },
    ];

    if (timer && timer.phase !== "idle") {
      staticActions.push({
        id: "timer-stop",
        group: "Timer",
        label: "Stop & Log current session",
        hint: "Timer",
        run: onStopTimer,
      });
    }

    if (timer?.mode === "pomodoro" && timer.phase === "break" && onSkipBreak) {
      staticActions.push({
        id: "timer-skip-break",
        group: "Timer",
        label: "Skip break",
        hint: "Pomodoro",
        run: onSkipBreak,
      });
    }

    if (timer && timer.mode !== "continuous" && onAddTime) {
      staticActions.push({
        id: "timer-add-time",
        group: "Timer",
        label: `Add +${timerIncrementMins} min to timer`,
        hint: "Timer",
        run: () => onAddTime(timerIncrementMins),
      });
    }

    if (timer?.phase === "idle" && onSetTimerMode) {
      for (const [mode, label] of [
        ["focus", "Switch timer mode to Focus"],
        ["pomodoro", "Switch timer mode to Pomodoro"],
        ["continuous", "Switch timer mode to Continuous"],
      ] as const) {
        if (timer.mode !== mode) {
          staticActions.push({
            id: `timer-mode-${mode}`,
            group: "Timer",
            label,
            hint: "Mode",
            run: () => onSetTimerMode(mode),
          });
        }
      }
    }

    if (onEnterFullscreen) {
      staticActions.push({
        id: "timer-fullscreen",
        group: "Timer",
        label: "Open Fullscreen Focus",
        hint: "Focus",
        run: onEnterFullscreen,
      });
    }

    if (onOpenFloat) {
      staticActions.push({
        id: "timer-float",
        group: "Timer",
        label: "Toggle Companion Widget",
        hint: "Widget",
        run: onOpenFloat,
      });
    }

    if (onSyncBackupsNow) {
      staticActions.push({
        id: "sync-backups-now",
        group: "Screens",
        label: "Sync backups now",
        hint: "Backup",
        run: onSyncBackupsNow,
      });
    }

    if (onToggleTheme) {
      staticActions.push({
        id: "toggle-theme",
        group: "Screens",
        label: nextThemeLabel
          ? `Switch to ${nextThemeLabel}`
          : `Switch to ${theme === "dark" ? "Light" : "Dark"} theme`,
        hint: "Theme",
        run: onToggleTheme,
      });
    }

    if (onOpenAppearance) {
      staticActions.push({
        id: "open-appearance",
        group: "Screens",
        label: "Open Appearance & Theme Studio",
        hint: "Themes",
        run: onOpenAppearance,
      });
    }

    const seenRoadmapIds = new Set<string>();
    const seenTopicIds = new Set<string>();

    for (const rm of roadmaps) {
      if (
        !lower ||
        rm.name.toLowerCase().includes(lower) ||
        (rm.description?.toLowerCase().includes(lower) ?? false) ||
        "roadmap".includes(lower)
      ) {
        seenRoadmapIds.add(rm.id);
        list.push({
          id: `rm-${rm.id}`,
          group: "Roadmaps",
          label: `Open ${rm.name}`,
          hint: rm.archivedAt ? "Archived" : "Roadmap",
          run: () => onOpenRoadmap(rm.id),
        });
      }
    }

    for (const topic of lower ? allTopics : availableTopics) {
      if (
        !lower ||
        topic.title.toLowerCase().includes(lower) ||
        topic.roadmapName.toLowerCase().includes(lower) ||
        topic.milestoneTitle.toLowerCase().includes(lower)
      ) {
        seenTopicIds.add(topic.topicId);
        list.push({
          id: `focus-${topic.topicId}`,
          group: "Topics",
          label: `Focus: ${topic.title}`,
          hint: `${topic.roadmapName} · ${topic.milestoneTitle}`,
          secondaryLabel: onOpenTopicNotes ? "Notes" : undefined,
          run: () => onFocusTopic(topic),
          runSecondary: onOpenTopicNotes
            ? () => onOpenTopicNotes(topic.roadmapId, topic.topicId)
            : undefined,
        });
      }
    }

    for (const action of staticActions) {
      if (
        !lower ||
        action.label.toLowerCase().includes(lower) ||
        action.hint.toLowerCase().includes(lower)
      ) {
        list.push(action);
      }
    }

    // Merge SQLite FTS5 global search hits when typing a query.
    if (lower.length >= 2 && !lower.startsWith("add ")) {
      for (const hit of remoteResults) {
        switch (hit.kind) {
          case "topic_note":
            if (hit.roadmapId && hit.topicId) {
              const rid = hit.roadmapId;
              const tid = hit.topicId;
              list.push({
                id: `fts-note-${tid}`,
                group: "Notes & Scratchpads",
                label: `${hit.title} — Notes`,
                hint: hit.subtitle ?? "Topic note",
                snippet: hit.snippet,
                run: () =>
                  onOpenTopicNotes ? onOpenTopicNotes(rid, tid) : onOpenRoadmap(rid),
              });
            }
            break;
          case "roadmap_scratchpad":
            if (hit.roadmapId) {
              const rid = hit.roadmapId;
              list.push({
                id: `fts-scratch-${rid}`,
                group: "Notes & Scratchpads",
                label: `${hit.title} — Scratchpad`,
                hint: hit.subtitle ?? "Scratchpad",
                snippet: hit.snippet,
                run: () =>
                  onOpenRoadmapNotes ? onOpenRoadmapNotes(rid) : onOpenRoadmap(rid),
              });
            }
            break;
          case "resource":
          case "topic_resource":
            list.push({
              id: `fts-res-${hit.kind}-${hit.id}-${hit.title}`,
              group: "Resources",
              label: hit.title,
              hint: hit.subtitle ?? "Resource",
              snippet: hit.snippet,
              secondaryLabel:
                hit.roadmapId && (hit.topicId ? onOpenTopicNotes : onOpenRoadmap)
                  ? "Open"
                  : undefined,
              run: () => {
                if (hit.url) {
                  void openExternalLink(hit.url);
                } else if (hit.roadmapId && hit.topicId && onOpenTopicNotes) {
                  onOpenTopicNotes(hit.roadmapId, hit.topicId);
                } else if (hit.roadmapId) {
                  onOpenRoadmap(hit.roadmapId);
                }
              },
              runSecondary: hit.roadmapId
                ? () => {
                    if (hit.topicId && onOpenTopicNotes) {
                      onOpenTopicNotes(hit.roadmapId!, hit.topicId);
                    } else {
                      onOpenRoadmap(hit.roadmapId!);
                    }
                  }
                : undefined,
            });
            break;
          case "roadmap":
            if (!seenRoadmapIds.has(hit.id)) {
              seenRoadmapIds.add(hit.id);
              list.push({
                id: `fts-rm-${hit.id}`,
                group: "Roadmaps",
                label: `Open ${hit.title}`,
                hint: hit.archived ? "Archived" : "Roadmap",
                run: () => onOpenRoadmap(hit.id),
              });
            }
            break;
          case "topic":
            if (hit.topicId && hit.roadmapId && !seenTopicIds.has(hit.topicId)) {
              seenTopicIds.add(hit.topicId);
              const rid = hit.roadmapId;
              const tid = hit.topicId;
              const topicPayload: NextUpTopicItem = {
                itemType: "topic",
                topicId: tid,
                milestoneId: "",
                milestoneTitle: hit.milestoneTitle ?? "",
                roadmapId: rid,
                roadmapName: hit.roadmapName ?? "",
                color: hit.color ?? "#3D6FB3",
                title: hit.title,
                done: Boolean(hit.done),
              };
              list.push({
                id: `fts-topic-${tid}`,
                group: "Topics",
                label: `${hit.done ? "✓ " : ""}Focus: ${hit.title}`,
                hint: hit.subtitle ?? "Topic",
                secondaryLabel: onOpenTopicNotes ? "Notes" : undefined,
                run: () => onFocusTopic(topicPayload),
                runSecondary: onOpenTopicNotes
                  ? () => onOpenTopicNotes(rid, tid)
                  : undefined,
              });
            }
            break;
          case "task":
            list.push({
              id: `fts-task-${hit.id}`,
              group: "Tasks & Timetable",
              label: `${hit.done ? "✓ " : ""}${hit.title}`,
              hint: hit.subtitle ? `Task · ${hit.subtitle}` : "Task",
              run: () => onSelectScreen("today"),
            });
            break;
          case "schedule":
            list.push({
              id: `fts-sched-${hit.id}`,
              group: "Tasks & Timetable",
              label: hit.title,
              hint: hit.subtitle ?? "Timetable",
              run: () => onSelectScreen("timetable"),
            });
            break;
          case "session":
            list.push({
              id: `fts-sess-${hit.id}`,
              group: "Sessions",
              label: hit.title,
              hint: hit.subtitle ?? "Session",
              snippet: hit.snippet,
              run: () => onSelectScreen("logs"),
            });
            break;
        }
      }
    }

    const orderMap = new Map(GROUP_ORDER.map((g, i) => [g, i]));
    list.sort((a, b) => (orderMap.get(a.group) ?? 99) - (orderMap.get(b.group) ?? 99));
    return list;
  }, [
    allTopics,
    availableTopics,
    onAddQuickTask,
    onAddTime,
    onEnterFullscreen,
    onFocusTopic,
    onOpenFloat,
    onOpenRoadmap,
    onOpenRoadmapNotes,
    onOpenTopicNotes,
    onSelectScreen,
    onSetTimerMode,
    onSkipBreak,
    onStartOrPauseTimer,
    onStopTimer,
    onSyncBackupsNow,
    onToggleTheme,
    onOpenAppearance,
    query,
    remoteResults,
    roadmaps,
    theme,
    nextThemeLabel,
    timer,
    timerIncrementMins,
    todayDate,
  ]);

  const execute = (action: PaletteAction | undefined, secondary = false) => {
    if (!action) return;
    if (secondary && action.runSecondary) {
      void action.runSecondary();
    } else {
      void action.run();
    }
    dialogRef.current?.close();
  };

  const activeIdx = selectedIndex < actions.length ? selectedIndex : 0;
  const activeOptionId =
    actions.length > 0 ? `${optionPrefix}-${activeIdx}` : undefined;
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const selectedEl = listRef.current?.querySelector<HTMLElement>('[data-selected="true"]');
    selectedEl?.scrollIntoView({ block: "nearest" });
  }, [activeIdx, open]);

  return (
    <dialog
      ref={dialogRef}
      className="focus-cmd-dialog"
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        onClose();
      }}
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2">
        <h2 id={titleId} className="focus-section-label">
          Search
        </h2>
        <form method="dialog">
          <button type="submit" className="focus-btn-quiet">
            Close
          </button>
        </form>
      </div>

      <div className="border-b border-[var(--border)]">
        <label htmlFor={inputId} className="visually-hidden">
          Search notes, roadmaps, topics, resources, tasks, sessions, or type add followed by a task
        </label>
        <input
          autoComplete="off"
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-activedescendant={activeOptionId}
          aria-autocomplete="list"
          className="w-full bg-transparent px-4 py-3 text-sm outline-none"
          placeholder="Search notes, topics, links, sessions, or type 'add Review ch 3 at 4pm'..."
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelectedIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSelectedIndex((i) => (actions.length === 0 ? 0 : (i + 1) % actions.length));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSelectedIndex((i) =>
                actions.length === 0 ? 0 : (i - 1 + actions.length) % actions.length,
              );
            } else if (e.key === "Enter") {
              e.preventDefault();
              execute(actions[activeIdx], e.shiftKey);
            }
          }}
        />
      </div>

      <div
        ref={listRef}
        id={listboxId}
        role="listbox"
        aria-label="Search results and commands"
        className="max-h-80 overflow-y-auto"
      >
        {actions.length === 0 ? (
          <p className="px-4 py-4 text-sm text-[var(--text-secondary)]">
            {searching ? "Searching…" : "No matching results."}
          </p>
        ) : (
          actions.map((action, idx) => {
            const showGroupHeader = idx === 0 || actions[idx - 1].group !== action.group;
            return (
              <div key={action.id}>
                {showGroupHeader && (
                  <div className="border-b border-[var(--border)] bg-[var(--bg-subtle)] px-4 py-1.5 text-[0.75rem] font-medium text-[var(--muted)]">
                    {action.group}
                  </div>
                )}
                <div
                  id={`${optionPrefix}-${idx}`}
                  role="option"
                  aria-selected={idx === activeIdx}
                  className="focus-cmd-item"
                  data-selected={idx === activeIdx ? "true" : "false"}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => execute(action, false)}
                >
                  <div className="min-w-0 flex-1 text-left">
                    <div className="truncate">{action.label}</div>
                    {action.snippet && (
                      <div className="mt-0.5 truncate text-xs text-[var(--muted)]">
                        {action.snippet}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {action.secondaryLabel && action.runSecondary && (
                      <button
                        type="button"
                        className="focus-btn-quiet text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          execute(action, true);
                        }}
                      >
                        {action.secondaryLabel}
                      </button>
                    )}
                    <span className="max-w-[12rem] truncate text-xs text-[var(--muted)]">
                      {action.hint}
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--bg-subtle)] px-4 py-2 text-[0.75rem] text-[var(--muted)]">
        <span>
          {searching
            ? "Searching all notes & data…"
            : 'Type "add <task> at 5pm" to schedule a task'}
        </span>
        <span>&uarr;&darr; navigate &middot; Enter run &middot; Shift+Enter notes &middot; Esc close</span>
      </div>
    </dialog>
  );
}
