import { useEffect, useRef, useState, type RefObject } from "react";
import type { NextUpTopicItem } from "../types";
import { resolveSwatchColor } from "../utils/builtinThemes";
import { topicMatches } from "../utils/format";
import type { TickedTopics } from "../utils/useTickedTopics";
import { AddTime } from "./AddTime";
import { CheckButton } from "./CheckButton";

interface WidgetGoalsProps {
  goals: NextUpTopicItem[];
  /** Every unfinished topic, which the search covers. */
  topics: NextUpTopicItem[];
  activeTopicId: string | null;
  /** False during a session, whose time must stay with its topic. */
  canChoose: boolean;
  searchRef: RefObject<HTMLInputElement | null>;
  onToggle: (topic: NextUpTopicItem, done: boolean) => void;
  onChoose: (topic: NextUpTopicItem) => void;
  /** Names a session that is not about a roadmap topic. */
  onNamePersonal: (name: string) => void;
  tickedByRoadmap?: Readonly<Record<string, TickedTopics>>;
  canAddTime?: (topicId: string) => boolean;
  onAddTime?: (entry: TickedTopics, minutes: number) => void;
  onUndoTime?: (entry: TickedTopics) => void;
  onExpireAddTime?: (entry: TickedTopics) => void;
}

/** Today's roadmap goals, which a search replaces with every matching topic. */
export function WidgetGoals({
  goals,
  topics,
  activeTopicId,
  canChoose,
  searchRef,
  onToggle,
  onChoose,
  onNamePersonal,
  tickedByRoadmap = {},
  canAddTime,
  onAddTime,
  onUndoTime,
  onExpireAddTime,
}: WidgetGoalsProps) {
  const [query, setQuery] = useState("");
  const headRef = useRef<HTMLDivElement | null>(null);
  const typed = query.trim();
  const inTitle = (t: NextUpTopicItem) => t.title.toLowerCase().includes(typed.toLowerCase());
  // Enter picks the first result, so names that match come before their milestone or roadmap.
  const shown = typed
    ? topics
        .filter((t) => topicMatches(t, typed))
        .sort((a, b) => Number(inTitle(b)) - Number(inTitle(a)))
    : goals;

  // Keep recently ticked rows visible briefly so the user can add time or untick inline.
  const extraTicked = !typed
    ? Object.values(tickedByRoadmap)
        .filter((entry) => !shown.some((t) => t.topicId === entry.row.topicId))
        .map((entry) => ({ ...entry.row, done: true }))
    : [];
  const displayed = [...shown, ...extraTicked];

  // Results start right below the search, however many tasks are above it.
  useEffect(() => {
    const list = headRef.current?.nextElementSibling as HTMLElement | null;
    const scroller = headRef.current?.parentElement;
    if (typed && list && scroller) {
      scroller.scrollTop = list.offsetTop - (headRef.current?.offsetHeight ?? 0);
    }
  }, [typed]);

  const choose = (topic: NextUpTopicItem) => {
    setQuery("");
    onChoose(topic);
  };
  const chooseTyped = () => {
    setQuery("");
    onNamePersonal(typed);
  };

  return (
    <>
      <div ref={headRef} className="focus-widget-goals-head">
        <span className="focus-widget-plan-title">Roadmap goals</span>
        <input
          ref={searchRef}
          type="text"
          className="focus-input focus-widget-search"
          autoComplete="off"
          maxLength={200}
          placeholder="Search all topics"
          aria-label={canChoose ? "Search all topics or name this session" : "Search all topics"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setQuery("");
              e.currentTarget.blur();
            } else if (e.key === "Enter" && typed && canChoose) {
              e.preventDefault();
              if (shown.length > 0) choose(shown[0]);
              else chooseTyped();
            }
          }}
        />
      </div>
      <ul
        className="focus-widget-goals divide-y divide-[var(--border-subtle)]"
        data-searching={typed !== ""}
        aria-label="Roadmap goals"
      >
        {displayed.map((topic, i) => {
          const active = topic.topicId === activeTopicId;
          const tickedEntry = tickedByRoadmap[topic.roadmapId];
          const showAddTime =
            tickedEntry &&
            tickedEntry.row.topicId === topic.topicId &&
            onAddTime &&
            onUndoTime &&
            onExpireAddTime;
          const isTickedDone =
            topic.done || Boolean(tickedEntry?.topics.some((t) => t.topicId === topic.topicId));
          return (
            <li key={topic.topicId} className="focus-widget-plan-row" data-active={active}>
              <CheckButton
                className="focus-widget-chk-btn"
                title={topic.title}
                checked={isTickedDone}
                onToggle={(done) => onToggle(topic, done)}
              />
              <span
                className="focus-widget-swatch"
                style={{ backgroundColor: resolveSwatchColor(topic.color) }}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <span
                  className={`block truncate text-[0.8125rem] ${
                    isTickedDone
                      ? "line-through text-[var(--text-muted)]"
                      : "text-[var(--text-primary)]"
                  }`}
                >
                  {topic.title}
                </span>
                {showAddTime ? (
                  <AddTime
                    ticked={tickedEntry}
                    canAdd={canAddTime ? canAddTime(topic.topicId) : true}
                    onAdd={(mins) => onAddTime(tickedEntry, mins)}
                    onUndo={() => onUndoTime(tickedEntry)}
                    onExpire={() => onExpireAddTime(tickedEntry)}
                  >
                    <span className="block truncate text-[0.75rem] text-[var(--muted)]">
                      {topic.roadmapName}
                    </span>
                  </AddTime>
                ) : (
                  <span className="block truncate text-[0.75rem] text-[var(--text-muted)]">
                    {topic.roadmapName}
                  </span>
                )}
              </div>
              {canChoose && !active && !isTickedDone && (
                <button
                  type="button"
                  // Enter in the search picks the first result, so that one always shows its button.
                  className={`focus-btn-quiet shrink-0 ${typed && i === 0 ? "" : "focus-reveal"}`}
                  aria-label={`Focus on ${topic.title}`}
                  onClick={() => choose(topic)}
                >
                  Focus
                </button>
              )}
            </li>
          );
        })}
        {typed && canChoose && (
          <li>
            <button type="button" className="focus-widget-name-btn" onClick={chooseTyped}>
              Study “{typed}” without a roadmap
            </button>
          </li>
        )}
        {displayed.length === 0 && !(typed && canChoose) && (
          <li className="py-2 text-[0.75rem] text-[var(--text-muted)]">
            {typed ? "No topics found." : "No goals for today."}
          </li>
        )}
      </ul>
    </>
  );
}
