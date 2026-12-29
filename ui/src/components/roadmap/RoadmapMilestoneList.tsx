import { useId, useState, type FormEvent } from "react";
import { api } from "../../api";
import type { MilestoneWithTopics, NextUpTopicItem, RoadmapSummary } from "../../types";
import { formatDuration, formatError, splitCommaList } from "../../utils/format";
import type { Notify } from "../../utils/toasts";
import type { TickedTopics } from "../../utils/useTickedTopics";
import { AddTime } from "../AddTime";
import { CheckButton } from "../CheckButton";
import { ConfirmButton } from "../ConfirmButton";
import { IconButton } from "../IconButton";
import { ArrowDownIcon, ArrowUpIcon, DocIcon, EditIcon, LinkIcon, TrashIcon } from "../Icons";
import { TopicActions } from "../TopicActions";

interface MilestoneDraft {
  /** `null` while adding a new milestone. */
  id: string | null;
  title: string;
  objective: string;
  days: number;
  /** Only used when adding. */
  topics: string;
}

const NEW_MILESTONE: MilestoneDraft = { id: null, title: "", objective: "", days: 7, topics: "" };

interface RoadmapMilestoneListProps {
  roadmap: RoadmapSummary;
  milestones: MilestoneWithTopics[];
  tickedHere: TickedTopics | undefined;
  canAddTime: (topicId: string) => boolean;
  onToggleTopic: (item: NextUpTopicItem, done: boolean, allowAddTime: boolean) => Promise<void>;
  onAddTime: (entry: TickedTopics, minutes: number) => Promise<void>;
  onUndoTime: (entry: TickedTopics) => Promise<void>;
  onExpireAddTime: (entry: TickedTopics) => void;
  onOpenTopicDrawer: (topicId: string, milestoneTitle: string, focus: "notes" | "resources") => void;
  onFocusTopic: (topic: NextUpTopicItem) => void;
  onReload: () => Promise<void>;
  onNotify: Notify;
  onError: (message: string) => void;
}

export function RoadmapMilestoneList({
  roadmap,
  milestones,
  tickedHere,
  canAddTime,
  onToggleTopic,
  onAddTime,
  onUndoTime,
  onExpireAddTime,
  onOpenTopicDrawer,
  onFocusTopic,
  onReload,
  onNotify,
  onError,
}: RoadmapMilestoneListProps) {
  const [msForm, setMsForm] = useState<MilestoneDraft | null>(null);
  const [addingTopicForMs, setAddingTopicForMs] = useState<string | null>(null);
  const [newTopicTitle, setNewTopicTitle] = useState("");
  const [renamingTopicId, setRenamingTopicId] = useState<string | null>(null);
  const [renameTopicDraft, setRenameTopicDraft] = useState("");

  const msFormId = useId();
  const msTitleId = useId();
  const msObjId = useId();
  const msDaysId = useId();
  const msTopicsId = useId();

  const addingMilestone = msForm?.id === null;

  const handleSaveMilestone = async (e: FormEvent) => {
    e.preventDefault();
    const title = msForm?.title.trim();
    if (!msForm || !title) return;
    const objective = msForm.objective.trim() || null;
    const durationDays = Math.max(1, Math.round(msForm.days) || 7);
    try {
      if (msForm.id === null) {
        const topics = splitCommaList(msForm.topics).map((t) => ({ title: t }));
        await api.addMilestone(roadmap.id, { title, objective, durationDays, topics });
      } else {
        // Sending the duration recalculates the roadmap's target days, so only send a new one.
        const old = milestones.find((m) => m.id === msForm.id);
        await api.updateMilestone(msForm.id, {
          title,
          objective,
          ...(old?.durationDays === durationDays ? {} : { durationDays }),
        });
      }
      setMsForm(null);
      await onReload();
    } catch (err) {
      onError(formatError(err));
    }
  };

  const handleMoveMilestone = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= milestones.length) return;
    const ids = milestones.map((m) => m.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    try {
      await api.reorderMilestones(roadmap.id, ids);
      await onReload();
    } catch (err) {
      onError(formatError(err));
    }
  };

  const handleDeleteMilestone = async (milestoneId: string) => {
    try {
      await api.deleteMilestone(milestoneId);
      await onReload();
    } catch (err) {
      onError(formatError(err));
    }
  };

  const handleAddTopic = async (e: FormEvent, milestoneId: string) => {
    e.preventDefault();
    const trimmed = newTopicTitle.trim();
    if (!trimmed) return;
    try {
      await api.addTopic(milestoneId, trimmed);
      setNewTopicTitle("");
      setAddingTopicForMs(null);
      await onReload();
    } catch (err) {
      onError(formatError(err));
    }
  };

  const handleSaveTopicRename = async (e: FormEvent, topicId: string) => {
    e.preventDefault();
    const trimmed = renameTopicDraft.trim();
    if (!trimmed) return;
    try {
      await api.updateTopicTitle(topicId, trimmed);
      setRenamingTopicId(null);
      await onReload();
    } catch (err) {
      onError(formatError(err));
    }
  };

  const handleMoveTopic = async (
    milestoneId: string,
    topicIds: string[],
    index: number,
    delta: -1 | 1,
  ) => {
    const target = index + delta;
    if (target < 0 || target >= topicIds.length) return;
    const next = [...topicIds];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    try {
      await api.reorderTopics(milestoneId, next);
      await onReload();
    } catch (err) {
      onError(formatError(err));
    }
  };

  const handleDeleteTopic = async (topicId: string) => {
    try {
      await api.deleteTopic(topicId);
      await onReload();
    } catch (err) {
      onError(formatError(err));
    }
  };

  const handleMoveTopicToMilestone = async (topicId: string, targetMilestoneId: string) => {
    if (!targetMilestoneId) return;
    try {
      await api.moveTopicToMilestone(topicId, targetMilestoneId);
      await onReload();
      onNotify("Moved topic to the other milestone");
    } catch (err) {
      onError(formatError(err));
    }
  };

  const milestoneForm = msForm && (
    <form
      aria-labelledby={msFormId}
      onSubmit={(e) => void handleSaveMilestone(e)}
      className="mb-6 space-y-3 border border-[var(--border)] p-4"
    >
      <h3 id={msFormId} className="focus-section-label">
        {msForm.id === null ? "New milestone" : "Edit milestone"}
      </h3>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_140px]">
        <div>
          <label htmlFor={msTitleId} className="section-lbl mb-1 block">
            Title
          </label>
          <input
            autoComplete="off"
            id={msTitleId}
            type="text"
            className="focus-input"
            value={msForm.title}
            onChange={(e) => setMsForm({ ...msForm, title: e.target.value })}
            required
          />
        </div>
        <div>
          <label htmlFor={msDaysId} className="section-lbl mb-1 block">
            Duration (days)
          </label>
          <input
            autoComplete="off"
            id={msDaysId}
            type="number"
            min={1}
            max={365}
            className="focus-input tabular"
            value={msForm.days}
            onChange={(e) => setMsForm({ ...msForm, days: Number(e.target.value) })}
          />
        </div>
      </div>

      <div>
        <label htmlFor={msObjId} className="section-lbl mb-1 block">
          Objective (optional)
        </label>
        <input
          autoComplete="off"
          id={msObjId}
          type="text"
          className="focus-input"
          value={msForm.objective}
          onChange={(e) => setMsForm({ ...msForm, objective: e.target.value })}
        />
      </div>

      {msForm.id === null && (
        <div>
          <label htmlFor={msTopicsId} className="section-lbl mb-1 block">
            Initial topics (optional, comma-separated)
          </label>
          <input
            autoComplete="off"
            id={msTopicsId}
            type="text"
            className="focus-input"
            placeholder="Topic 1, Topic 2"
            value={msForm.topics}
            onChange={(e) => setMsForm({ ...msForm, topics: e.target.value })}
          />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="submit" className="focus-btn focus-btn-primary">
          {msForm.id === null ? "Add milestone" : "Save milestone"}
        </button>
        {msForm.id !== null && (
          <button type="button" className="focus-btn" onClick={() => setMsForm(null)}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );

  return (
    <div className="mb-6 border-b border-[var(--border)] pb-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="focus-section-label">Milestones &amp; Topics</h2>
        <button
          type="button"
          className="focus-btn"
          onClick={() => setMsForm(addingMilestone ? null : NEW_MILESTONE)}
        >
          {addingMilestone ? "Cancel" : "+ Add milestone"}
        </button>
      </div>

      {addingMilestone && milestoneForm}

      {milestones.length === 0 ? (
        <p className="py-3 text-sm text-[var(--text-secondary)]">
          No milestones yet. Add a milestone to track topics.
        </p>
      ) : (
        <div className="space-y-6">
          {milestones.map((ms, msIdx) => {
            const topicIds = ms.topics.map((t) => t.id);
            const doneCount = ms.topics.filter((t) => t.done).length;
            return (
              <div key={ms.id} className="border-t border-[var(--border)] pt-4">
                {msForm?.id === ms.id ? (
                  milestoneForm
                ) : (
                  <div className="mb-2 flex flex-wrap items-baseline justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-baseline gap-2.5">
                        <span className="section-lbl tabular">Milestone {msIdx + 1}</span>
                        <h3 className="text-sm font-semibold">{ms.title}</h3>
                        <span className="text-xs text-[var(--muted)] tabular">
                          {ms.status} · {doneCount}/{ms.topics.length} topics · {ms.durationDays}d
                          {ms.loggedMinutes > 0
                            ? ` · ${formatDuration(ms.loggedMinutes)} logged`
                            : ""}
                        </span>
                      </div>
                      {ms.objective && (
                        <p className="mt-0.5 text-[0.8125rem] text-[var(--text-secondary)]">
                          {ms.objective}
                        </p>
                      )}
                    </div>

                    <div className="focus-row-icons">
                      <IconButton
                        icon={<EditIcon />}
                        tip="Edit milestone"
                        onClick={() =>
                          setMsForm({
                            id: ms.id,
                            title: ms.title,
                            objective: ms.objective ?? "",
                            days: ms.durationDays,
                            topics: "",
                          })
                        }
                      />
                      <IconButton
                        icon={<ArrowUpIcon />}
                        tip="Move milestone up"
                        disabled={msIdx === 0}
                        onClick={() => void handleMoveMilestone(msIdx, -1)}
                      />
                      <IconButton
                        icon={<ArrowDownIcon />}
                        tip="Move milestone down"
                        disabled={msIdx === milestones.length - 1}
                        onClick={() => void handleMoveMilestone(msIdx, 1)}
                      />
                      <ConfirmButton
                        icon={<TrashIcon />}
                        label="Delete milestone"
                        confirmLabel={
                          ms.topics.length > 0
                            ? `Click again to delete it with its ${ms.topics.length} topic${ms.topics.length === 1 ? "" : "s"}.`
                            : "Click again to delete."
                        }
                        onConfirm={() => void handleDeleteMilestone(ms.id)}
                      />
                    </div>
                  </div>
                )}

                {ms.topics.length === 0 ? (
                  <p className="py-2 text-[0.8125rem] text-[var(--text-secondary)]">
                    No topics in this milestone.
                  </p>
                ) : (
                  <ul className="focus-topic-rows">
                    {ms.topics.map((topic, tIdx) => {
                      const item: NextUpTopicItem = {
                        topicId: topic.id,
                        milestoneId: ms.id,
                        milestoneTitle: ms.title,
                        roadmapId: roadmap.id,
                        roadmapName: roadmap.name,
                        color: roadmap.color,
                        title: topic.title,
                        done: topic.done,
                      };
                      const added = tickedHere?.row.topicId === topic.id ? tickedHere : null;
                      const showsAddTime =
                        added && (added.status !== "offer" || canAddTime(topic.id));
                      const logged = topic.loggedMinutes > 0 && (
                        <span className="text-[0.75rem] text-[var(--muted)] tabular">
                          {formatDuration(topic.loggedMinutes)}
                        </span>
                      );
                      return (
                        <li key={topic.id} className="focus-nextup-row">
                          <CheckButton
                            title={topic.title}
                            checked={topic.done}
                            onToggle={(done) => void onToggleTopic(item, done, canAddTime(topic.id))}
                          />

                          <div className="min-w-0 flex-1">
                            {renamingTopicId === topic.id ? (
                              <form
                                onSubmit={(e) => void handleSaveTopicRename(e, topic.id)}
                                className="flex flex-wrap gap-2"
                              >
                                <label htmlFor={`rename-${topic.id}`} className="visually-hidden">
                                  Topic title
                                </label>
                                <input
                                  autoComplete="off"
                                  id={`rename-${topic.id}`}
                                  type="text"
                                  className="focus-input max-w-sm"
                                  value={renameTopicDraft}
                                  onChange={(e) => setRenameTopicDraft(e.target.value)}
                                  required
                                />
                                <button type="submit" className="focus-btn focus-btn-primary">
                                  Save
                                </button>
                                <button
                                  type="button"
                                  className="focus-btn"
                                  onClick={() => setRenamingTopicId(null)}
                                >
                                  Cancel
                                </button>
                              </form>
                            ) : (
                              <div
                                className={`flex items-center gap-2 ${showsAddTime ? "" : "flex-wrap"}`}
                              >
                                <span
                                  // One line, so that the row does not grow.
                                  className={`${showsAddTime ? "min-w-0 truncate" : ""} ${
                                    topic.done ? "line-through text-[var(--muted)]" : ""
                                  }`}
                                >
                                  {topic.title}
                                </span>
                                {added ? (
                                  <AddTime
                                    ticked={added}
                                    canAdd={canAddTime(topic.id)}
                                    onAdd={(mins) => void onAddTime(added, mins)}
                                    onUndo={() => void onUndoTime(added)}
                                    onExpire={() => onExpireAddTime(added)}
                                  >
                                    {logged}
                                  </AddTime>
                                ) : (
                                  logged
                                )}
                              </div>
                            )}
                          </div>

                          <TopicActions
                            title={topic.title}
                            isFirst={tIdx === 0}
                            isLast={tIdx === ms.topics.length - 1}
                            otherMilestones={milestones.flatMap((m, mIdx) =>
                              m.id === ms.id ? [] : [{ id: m.id, label: `${mIdx + 1}. ${m.title}` }],
                            )}
                            onRename={() => {
                              setRenamingTopicId(topic.id);
                              setRenameTopicDraft(topic.title);
                            }}
                            onMove={(delta) => void handleMoveTopic(ms.id, topicIds, tIdx, delta)}
                            onMoveToMilestone={(id) => void handleMoveTopicToMilestone(topic.id, id)}
                            onRemove={() => void handleDeleteTopic(topic.id)}
                          >
                            <div
                              className="focus-topic-tray"
                              role="group"
                              aria-label="Topic notes and resources"
                            >
                              <button
                                type="button"
                                className="focus-topic-tray-btn"
                                data-populated={topic.notesMarkdown?.trim() ? "true" : "false"}
                                data-tip={
                                  topic.notesMarkdown?.trim()
                                    ? "Open topic notes"
                                    : "Add topic notes"
                                }
                                aria-label={`Notes for ${topic.title}`}
                                onClick={() =>
                                  onOpenTopicDrawer(
                                    topic.id,
                                    `Milestone ${msIdx + 1} · ${ms.title}`,
                                    "notes",
                                  )
                                }
                              >
                                <DocIcon size={14} filled={Boolean(topic.notesMarkdown?.trim())} />
                              </button>
                              <button
                                type="button"
                                className="focus-topic-tray-btn"
                                data-populated={topic.resources.length > 0 ? "true" : "false"}
                                data-tip={
                                  topic.resources.length > 0
                                    ? `${topic.resources.length} topic resource${topic.resources.length === 1 ? "" : "s"}`
                                    : "Add topic resources"
                                }
                                aria-label={`Resources for ${topic.title}`}
                                onClick={() =>
                                  onOpenTopicDrawer(
                                    topic.id,
                                    `Milestone ${msIdx + 1} · ${ms.title}`,
                                    "resources",
                                  )
                                }
                              >
                                <LinkIcon size={14} />
                                {topic.resources.length > 0 && (
                                  <span className="text-[0.75rem] tabular-nums leading-none">
                                    {topic.resources.length}
                                  </span>
                                )}
                              </button>
                            </div>

                            {!topic.done && (
                              <button
                                type="button"
                                className="focus-btn-quiet text-[var(--ink)]"
                                onClick={() => onFocusTopic(item)}
                              >
                                Focus
                              </button>
                            )}
                          </TopicActions>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {addingTopicForMs === ms.id ? (
                  <form
                    onSubmit={(e) => void handleAddTopic(e, ms.id)}
                    className="mt-2 flex flex-wrap gap-2 border-t border-[var(--border)] pt-3"
                  >
                    <label htmlFor={`add-topic-${ms.id}`} className="visually-hidden">
                      New topic title
                    </label>
                    <input
                      autoComplete="off"
                      id={`add-topic-${ms.id}`}
                      type="text"
                      className="focus-input max-w-md"
                      placeholder="New topic title"
                      value={newTopicTitle}
                      onChange={(e) => setNewTopicTitle(e.target.value)}
                      required
                    />
                    <button type="submit" className="focus-btn focus-btn-primary">
                      Add topic
                    </button>
                    <button
                      type="button"
                      className="focus-btn"
                      onClick={() => {
                        setAddingTopicForMs(null);
                        setNewTopicTitle("");
                      }}
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    className="focus-btn-quiet px-0"
                    onClick={() => {
                      setAddingTopicForMs(ms.id);
                      setNewTopicTitle("");
                    }}
                  >
                    + Add topic
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
