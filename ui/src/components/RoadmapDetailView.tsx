import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api } from "../api";
import type {
  CommandError,
  NextUpTopicItem,
  RoadmapDetail,
  TopicRecord,
} from "../types";
import type { PendingDeletes } from "../utils/delayedDelete";
import { formatDuration, formatError } from "../utils/format";
import { resolveSwatchColor } from "../utils/builtinThemes";
import { roadmapActions } from "../utils/roadmapActions";
import { openExternalLink } from "../utils/runtime";
import type { Notify } from "../utils/toasts";
import { useTickedTopics } from "../utils/useTickedTopics";
import { ColorSwatches } from "./ColorSwatches";
import { RoadmapActionButtons } from "./RoadmapActionButtons";
import { TopicDrawer } from "./TopicDrawer";
import { RoadmapMilestoneList } from "./roadmap/RoadmapMilestoneList";
import { RoadmapNotesTab } from "./roadmap/RoadmapNotesTab";
import { RoadmapStudySheet } from "./roadmap/RoadmapStudySheet";

interface RoadmapDetailViewProps {
  pendingDeletes: PendingDeletes;
  roadmapId: string;
  initialTopicId?: string | null;
  initialDetailTab?: "list" | "notes" | "study-sheet" | null;
  onClearInitialTarget?: () => void;
  refreshSignal?: number;
  onBack: () => void;
  onDataChanged: () => Promise<void>;
  onFocusTopic: (topic: NextUpTopicItem) => void;
  canAddTime: (topicId: string) => boolean;
  onNotify: Notify;
  onError: (message: string) => void;
}

export function RoadmapDetailView({
  pendingDeletes,
  roadmapId,
  initialTopicId,
  initialDetailTab,
  onClearInitialTarget,
  refreshSignal,
  onBack,
  onDataChanged,
  onFocusTopic,
  canAddTime,
  onNotify,
  onError,
}: RoadmapDetailViewProps) {
  const [detail, setDetail] = useState<RoadmapDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailTab, setDetailTab] = useState<"list" | "notes" | "study-sheet">("list");
  const [drawerState, setDrawerState] = useState<{
    topicId: string;
    milestoneTitle: string;
    focus: "notes" | "resources";
  } | null>(null);

  // Metadata edit form
  const [editingDetails, setEditingDetails] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [descDraft, setDescDraft] = useState("");
  const [statusDraft, setStatusDraft] = useState("active");
  const [targetDaysDraft, setTargetDaysDraft] = useState(90);

  // Scratchpad autosave
  const [scratchpad, setScratchpad] = useState("");
  const [scratchpadStatus, setScratchpadStatus] = useState<"Saved" | "Saving..." | "Unsaved">(
    "Saved",
  );
  const scratchpadTimerRef = useRef<number | null>(null);
  const scratchpadDirtyRef = useRef(false);

  const { hiddenKeys, scheduleDelete } = pendingDeletes;

  const headingId = useId();
  const editNameId = useId();
  const editDescId = useId();
  const editStatusId = useId();
  const editDaysId = useId();

  const loadSeqRef = useRef(0);
  const scratchpadSeqRef = useRef(0);
  const scratchpadRef = useRef(scratchpad);
  scratchpadRef.current = scratchpad;

  const loadDetail = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const next = await api.getRoadmap(roadmapId);
      if (seq !== loadSeqRef.current) return;
      setDetail(next);
      if (!scratchpadDirtyRef.current) {
        setScratchpad(next.roadmap.scratchpad ?? "");
        setScratchpadStatus("Saved");
      }
      setLoading(false);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setLoading(false);
      // Deleted while its page was open. The page says so itself.
      if ((err as CommandError)?.code === "not_found") setDetail(null);
      else onError(formatError(err));
    }
  }, [onError, roadmapId]);

  useEffect(() => {
    const targetId = roadmapId;
    setLoading(true);
    scratchpadDirtyRef.current = false;
    void loadDetail();

    const flushPendingForTarget = () => {
      if (scratchpadTimerRef.current !== null) {
        window.clearTimeout(scratchpadTimerRef.current);
        scratchpadTimerRef.current = null;
      }
      if (scratchpadDirtyRef.current) {
        const val = scratchpadRef.current;
        scratchpadDirtyRef.current = false;
        void api.updateRoadmap(targetId, { scratchpad: val.trim() ? val : null }).catch(() => {});
      }
    };

    window.addEventListener("beforeunload", flushPendingForTarget);
    window.addEventListener("pagehide", flushPendingForTarget);
    return () => {
      window.removeEventListener("beforeunload", flushPendingForTarget);
      window.removeEventListener("pagehide", flushPendingForTarget);
      flushPendingForTarget();
    };
  }, [loadDetail, roadmapId]);

  useEffect(() => {
    if (refreshSignal === undefined || refreshSignal === 0) return;
    void loadDetail();
  }, [refreshSignal, loadDetail]);

  // Open a specific topic's notes drawer or roadmap tab when jumped to from Ctrl+K search.
  useEffect(() => {
    if (!detail) return;
    if (initialTopicId) {
      for (const ms of detail.milestones) {
        if (ms.topics.some((t) => t.id === initialTopicId)) {
          setDetailTab("list");
          setDrawerState({
            topicId: initialTopicId,
            milestoneTitle: ms.title,
            focus: "notes",
          });
          onClearInitialTarget?.();
          return;
        }
      }
      onClearInitialTarget?.();
    } else if (initialDetailTab) {
      setDetailTab(initialDetailTab);
      onClearInitialTarget?.();
    }
  }, [detail, initialDetailTab, initialTopicId, onClearInitialTarget]);

  const flushScratchpad = useCallback(
    async (value: string) => {
      if (!scratchpadDirtyRef.current) return;
      const targetId = roadmapId;
      const seq = scratchpadSeqRef.current;
      scratchpadDirtyRef.current = false;
      if (scratchpadTimerRef.current !== null) {
        window.clearTimeout(scratchpadTimerRef.current);
        scratchpadTimerRef.current = null;
      }
      setScratchpadStatus("Saving...");
      try {
        await api.updateRoadmap(targetId, {
          scratchpad: value.trim() ? value : null,
        });
        if (seq === scratchpadSeqRef.current) {
          setScratchpadStatus("Saved");
        }
      } catch (err) {
        if (seq === scratchpadSeqRef.current) {
          scratchpadDirtyRef.current = true;
          setScratchpadStatus("Unsaved");
        }
        onError(formatError(err));
      }
    },
    [onError, roadmapId],
  );

  const handleScratchpadChange = (value: string) => {
    scratchpadSeqRef.current += 1;
    setScratchpad(value);
    scratchpadDirtyRef.current = true;
    setScratchpadStatus("Unsaved");
    if (scratchpadTimerRef.current !== null) {
      window.clearTimeout(scratchpadTimerRef.current);
    }
    scratchpadTimerRef.current = window.setTimeout(() => {
      scratchpadTimerRef.current = null;
      void flushScratchpad(value);
    }, 600);
  };

  const reload = useCallback(
    async () => void (await Promise.all([loadDetail(), onDataChanged()])),
    [loadDetail, onDataChanged],
  );
  const { ticked, toggleTopic, addTime, undoTime, expire } = useTickedTopics({
    onChanged: reload,
    onError,
  });
  const tickedHere = ticked[roadmapId];

  if (loading && !detail) {
    return <p className="text-sm text-[var(--text-secondary)]">Loading roadmap…</p>;
  }

  if (!detail) {
    return (
      <div>
        <button type="button" className="focus-btn-quiet mb-4 px-0" onClick={onBack}>
          ← All roadmaps
        </button>
        <p className="text-sm text-[var(--text-secondary)]">Roadmap not found.</p>
      </div>
    );
  }

  const { roadmap, milestones } = detail;
  const resources = detail.resources.filter((r) => !hiddenKeys.has(`resource:${r.id}`));

  let activeDrawerTopic: TopicRecord | null = null;
  if (drawerState) {
    for (const ms of milestones) {
      const found = ms.topics.find((t) => t.id === drawerState.topicId);
      if (found) {
        activeDrawerTopic = found;
        break;
      }
    }
  }

  const handleOpenExternal = (url: string) =>
    openExternalLink(url, (err) => onError(formatError(err)));

  const toggleEditDetails = () => {
    if (!editingDetails) {
      setNameDraft(roadmap.name);
      setDescDraft(roadmap.description ?? "");
      setStatusDraft(roadmap.status);
      setTargetDaysDraft(roadmap.targetDays);
    }
    setEditingDetails(!editingDetails);
  };

  const actions = roadmapActions({ onDataChanged, onNotify, onError });

  const handlePickSwatch = async (hex: string) => {
    try {
      await api.updateRoadmap(roadmap.id, { color: hex });
      await reload();
    } catch (err) {
      onError(formatError(err));
    }
  };

  const handleSaveDetails = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed) return;
    try {
      await api.updateRoadmap(roadmap.id, {
        name: trimmed,
        description: descDraft.trim() || null,
        status: statusDraft,
        targetDays: Math.max(1, targetDaysDraft || 90),
      });
      setEditingDetails(false);
      await reload();
    } catch (err) {
      onError(formatError(err));
    }
  };

  return (
    <section aria-labelledby={headingId} className="pb-14">
      <button type="button" className="focus-btn-quiet mb-3 px-0" onClick={onBack}>
        ← All roadmaps
      </button>

      <header className="mb-7 flex flex-wrap items-baseline justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className="focus-swatch-dot"
              style={{ backgroundColor: resolveSwatchColor(roadmap.color) }}
              aria-hidden="true"
            />
            <h1 id={headingId} className="focus-page-title">
              {roadmap.name}
            </h1>
            {roadmap.status !== "active" && (
              <span className="section-lbl capitalize">{roadmap.status}</span>
            )}
            {roadmap.archivedAt && <span className="section-lbl">Archived</span>}
          </div>
          <p className="mt-1.5 text-[0.8125rem] text-[var(--text-secondary)] tabular">
            {roadmap.completedTopics}/{roadmap.totalTopics} topics ·{" "}
            {roadmap.completedMilestones}/{roadmap.totalMilestones} milestones ·{" "}
            {formatDuration(roadmap.totalMinutes)} studied · {roadmap.targetDays}d target
          </p>
          {roadmap.description && (
            <p className="mt-1.5 max-w-2xl text-sm text-[var(--text-secondary)]">
              {roadmap.description}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <RoadmapActionButtons roadmap={roadmap} actions={actions} onGone={onBack} />
          {!roadmap.archivedAt && (
            <button type="button" className="focus-btn ml-1" onClick={toggleEditDetails}>
              {editingDetails ? "Close edit" : "Edit details"}
            </button>
          )}
        </div>
      </header>

      {editingDetails && (
        <form
          onSubmit={(e) => void handleSaveDetails(e)}
          className="mb-6 space-y-4 border border-[var(--border)] p-5"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor={editNameId} className="section-lbl mb-1.5 block">
                Name
              </label>
              <input
                autoComplete="off"
                id={editNameId}
                type="text"
                className="focus-input"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                required
              />
            </div>

            <div>
              <label htmlFor={editStatusId} className="section-lbl mb-1.5 block">
                Status
              </label>
              <select
                id={editStatusId}
                className="focus-input"
                value={statusDraft}
                onChange={(e) => setStatusDraft(e.target.value)}
              >
                <option value="active">Active</option>
                <option value="planned">Planned</option>
                <option value="paused">Paused</option>
                <option value="completed">Completed</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor={editDescId} className="section-lbl mb-1.5 block">
              Description
            </label>
            <input
              autoComplete="off"
              id={editDescId}
              type="text"
              className="focus-input"
              value={descDraft}
              onChange={(e) => setDescDraft(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor={editDaysId} className="section-lbl mb-1.5 block">
                Target days
              </label>
              <input
                autoComplete="off"
                id={editDaysId}
                type="number"
                min={1}
                max={730}
                className="focus-input tabular"
                value={targetDaysDraft}
                onChange={(e) => setTargetDaysDraft(Number(e.target.value))}
              />
              <p className="mt-1 text-[0.8125rem] text-[var(--text-secondary)]">
                Updates by itself when you change milestones.
              </p>
            </div>
          </div>

          <div className="border-t border-[var(--border)] pt-4">
            <fieldset className="border-0 p-0">
              <legend className="section-lbl mb-1">Color</legend>
              <ColorSwatches
                value={roadmap.color.toUpperCase()}
                onChange={(hex) => void handlePickSwatch(hex)}
              />
            </fieldset>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="submit" className="focus-btn focus-btn-primary">
              Save details
            </button>
            <button
              type="button"
              className="focus-btn"
              onClick={() => setEditingDetails(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div role="tablist" aria-label="Roadmap view mode" className="focus-mode-bar mb-6">
        <button
          type="button"
          role="tab"
          aria-selected={detailTab === "list"}
          className="focus-mode-tab"
          onClick={() => setDetailTab("list")}
        >
          List
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={detailTab === "notes"}
          className="focus-mode-tab"
          onClick={() => setDetailTab("notes")}
        >
          Notes &amp; Resources
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={detailTab === "study-sheet"}
          className="focus-mode-tab"
          onClick={() => setDetailTab("study-sheet")}
        >
          Study Sheet
        </button>
      </div>

      {detailTab === "study-sheet" && (
        <RoadmapStudySheet
          roadmap={roadmap}
          milestones={milestones}
          scratchpad={scratchpad}
          resources={resources}
          onOpenExternal={handleOpenExternal}
          onEditTopicNotes={(topicId, milestoneTitle) =>
            setDrawerState({ topicId, milestoneTitle, focus: "notes" })
          }
          onNotify={onNotify}
          onError={onError}
        />
      )}

      {detailTab === "list" && (
        <RoadmapMilestoneList
          roadmap={roadmap}
          milestones={milestones}
          tickedHere={tickedHere}
          canAddTime={canAddTime}
          onToggleTopic={toggleTopic}
          onAddTime={addTime}
          onUndoTime={undoTime}
          onExpireAddTime={expire}
          onOpenTopicDrawer={(topicId, milestoneTitle, focus) =>
            setDrawerState({ topicId, milestoneTitle, focus })
          }
          onFocusTopic={onFocusTopic}
          onReload={reload}
          onNotify={onNotify}
          onError={onError}
        />
      )}

      {detailTab === "notes" && (
        <RoadmapNotesTab
          roadmapId={roadmap.id}
          scratchpad={scratchpad}
          scratchpadStatus={scratchpadStatus}
          onScratchpadChange={handleScratchpadChange}
          onFlushScratchpad={flushScratchpad}
          resources={resources}
          scheduleDelete={scheduleDelete}
          onOpenExternal={handleOpenExternal}
          onReloadDetail={loadDetail}
          onError={onError}
        />
      )}

      <TopicDrawer
        topic={activeDrawerTopic}
        milestoneTitle={drawerState?.milestoneTitle ?? ""}
        initialFocus={drawerState?.focus ?? "notes"}
        onClose={() => setDrawerState(null)}
        onUpdated={reload}
        onError={onError}
      />
    </section>
  );
}
