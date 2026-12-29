import { useId, useState, type FormEvent } from "react";
import { api } from "../../api";
import type { ResourceRecord } from "../../types";
import type { PendingDeletes } from "../../utils/delayedDelete";
import { formatError } from "../../utils/format";
import { IconButton } from "../IconButton";
import { EditIcon, TrashIcon } from "../Icons";
import { MarkdownMath } from "../MarkdownMath";
import { Segmented } from "../Segmented";
import { PRESET_RESOURCE_TYPES, ResourceTypeBadge } from "./ResourceTypeBadge";

interface RoadmapNotesTabProps {
  roadmapId: string;
  scratchpad: string;
  scratchpadStatus: "Saved" | "Saving..." | "Unsaved";
  onScratchpadChange: (value: string) => void;
  onFlushScratchpad: (value: string) => Promise<void>;
  resources: ResourceRecord[];
  scheduleDelete: PendingDeletes["scheduleDelete"];
  onOpenExternal: (url: string) => void;
  onReloadDetail: () => Promise<void>;
  onError: (message: string) => void;
}

export function RoadmapNotesTab({
  roadmapId,
  scratchpad,
  scratchpadStatus,
  onScratchpadChange,
  onFlushScratchpad,
  resources,
  scheduleDelete,
  onOpenExternal,
  onReloadDetail,
  onError,
}: RoadmapNotesTabProps) {
  const [scratchpadMode, setScratchpadMode] = useState<"write" | "preview">("write");
  const [resTitle, setResTitle] = useState("");
  const [resUrl, setResUrl] = useState("");
  const [resType, setResType] = useState("link");
  const [resCustomType, setResCustomType] = useState("");
  const [editingResId, setEditingResId] = useState<string | null>(null);
  const [editResTitle, setEditResTitle] = useState("");
  const [editResUrl, setEditResUrl] = useState("");
  const [editResType, setEditResType] = useState("link");
  const [editResCustomType, setEditResCustomType] = useState("");

  const scratchpadId = useId();
  const resFormId = useId();
  const resTitleId = useId();
  const resUrlId = useId();
  const resTypeId = useId();

  const handleAddResource = async (e: FormEvent) => {
    e.preventDefault();
    const title = resTitle.trim();
    const url = resUrl.trim();
    const resolvedType = resType === "__custom__" ? resCustomType.trim() : resType;
    if (!title || !url || !resolvedType) return;
    try {
      await api.addResource({
        roadmapId,
        title,
        url,
        type: resolvedType,
      });
      setResTitle("");
      setResUrl("");
      setResType("link");
      setResCustomType("");
      await onReloadDetail();
    } catch (err) {
      onError(formatError(err));
    }
  };

  const handleSaveResourceEdit = async (e: FormEvent, resourceId: string) => {
    e.preventDefault();
    const title = editResTitle.trim();
    const url = editResUrl.trim();
    const resolvedType = editResType === "__custom__" ? editResCustomType.trim() : editResType;
    if (!title || !url || !resolvedType) return;
    try {
      await api.updateResource(resourceId, {
        title,
        url,
        type: resolvedType,
      });
      setEditingResId(null);
      await onReloadDetail();
    } catch (err) {
      onError(formatError(err));
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* ROADMAP SCRATCHPAD */}
      <div className="border-b border-[var(--border)] pb-6">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <label htmlFor={scratchpadId} className="focus-section-label">
              Roadmap Scratchpad
            </label>
            <Segmented
              small
              label="Scratchpad mode"
              options={[
                { id: "write", label: "Write" },
                { id: "preview", label: "Preview" },
              ]}
              value={scratchpadMode}
              onChange={(mode) => {
                if (mode === "preview") {
                  void onFlushScratchpad(scratchpad);
                }
                setScratchpadMode(mode);
              }}
            />
          </div>
          <span className="text-xs text-[var(--muted)]">{scratchpadStatus}</span>
        </div>
        {scratchpadMode === "write" ? (
          <textarea
            autoComplete="off"
            id={scratchpadId}
            className="focus-textarea min-h-[12rem]"
            placeholder="Notes, key ideas or formulas for this roadmap. Markdown and math work here."
            value={scratchpad}
            onChange={(e) => onScratchpadChange(e.target.value)}
            onBlur={() => void onFlushScratchpad(scratchpad)}
          />
        ) : (
          <div className="min-h-[12rem] rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] p-4">
            {scratchpad.trim() ? (
              <MarkdownMath content={scratchpad} />
            ) : (
              <p className="text-sm text-[var(--text-secondary)]">
                Nothing in the roadmap scratchpad yet.
              </p>
            )}
          </div>
        )}
      </div>

      {/* ROADMAP RESOURCES */}
      <div>
        <h2 className="focus-section-label mb-3">Roadmap Resources</h2>
        {resources.length === 0 ? (
          <p className="py-2 text-sm text-[var(--text-secondary)]">
            No roadmap resources added yet.
          </p>
        ) : (
          <ul>
            {resources.map((r) => (
              <li key={r.id} className="focus-nextup-row items-center gap-3">
                {editingResId === r.id ? (
                  <form
                    onSubmit={(e) => void handleSaveResourceEdit(e, r.id)}
                    className="grid flex-1 grid-cols-1 gap-2 py-1 md:grid-cols-[1.2fr_2fr_150px_auto_auto]"
                  >
                    <input
                      autoComplete="off"
                      type="text"
                      className="focus-input"
                      value={editResTitle}
                      onChange={(e) => setEditResTitle(e.target.value)}
                      aria-label="Edit resource title"
                      required
                    />
                    <input
                      autoComplete="off"
                      type="url"
                      className="focus-input"
                      value={editResUrl}
                      onChange={(e) => setEditResUrl(e.target.value)}
                      aria-label="Edit resource URL"
                      required
                    />
                    {editResType === "__custom__" ? (
                      <div className="flex items-center gap-1">
                        <input
                          autoComplete="off"
                          type="text"
                          autoFocus
                          className="focus-input flex-1 min-w-0"
                          placeholder="Custom type…"
                          value={editResCustomType}
                          onChange={(e) => setEditResCustomType(e.target.value)}
                          aria-label="Custom resource type"
                          required
                        />
                        <button
                          type="button"
                          className="focus-btn-quiet shrink-0 px-2"
                          data-tip="Back to preset types"
                          aria-label="Back to preset types"
                          onClick={() => {
                            setEditResType("link");
                            setEditResCustomType("");
                          }}
                        >
                          ×
                        </button>
                      </div>
                    ) : (
                      <select
                        className="focus-input"
                        value={editResType}
                        onChange={(e) => setEditResType(e.target.value)}
                        aria-label="Edit resource type"
                      >
                        <option value="link">Link</option>
                        <option value="video">Video</option>
                        <option value="youtube">YouTube</option>
                        <option value="book">Book</option>
                        <option value="doc">Doc</option>
                        <option value="__custom__">Custom…</option>
                      </select>
                    )}
                    <button type="submit" className="focus-btn focus-btn-primary">
                      Save
                    </button>
                    <button
                      type="button"
                      className="focus-btn"
                      onClick={() => setEditingResId(null)}
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <ResourceTypeBadge type={r.type} />
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onOpenExternal(r.url)}
                        className="block max-w-full truncate text-left text-sm font-medium text-[var(--text-primary)] hover:underline cursor-pointer"
                        data-tip={r.url}
                      >
                        {r.title}
                      </button>
                      <p className="truncate text-xs text-[var(--muted)]">{r.url}</p>
                    </div>
                    <div className="focus-row-icons">
                      <IconButton
                        icon={<EditIcon />}
                        tip="Edit"
                        label={`Edit ${r.title}`}
                        onClick={() => {
                          const lower = r.type.trim().toLowerCase();
                          setEditingResId(r.id);
                          setEditResTitle(r.title);
                          setEditResUrl(r.url);
                          if (PRESET_RESOURCE_TYPES.has(lower)) {
                            setEditResType(lower);
                            setEditResCustomType("");
                          } else {
                            setEditResType("__custom__");
                            setEditResCustomType(r.type);
                          }
                        }}
                      />
                      <IconButton
                        icon={<TrashIcon />}
                        tip="Remove"
                        label={`Remove ${r.title}`}
                        className="focus-btn-quiet-danger"
                        onClick={() =>
                          scheduleDelete(`resource:${r.id}`, r.title, () =>
                            api.deleteResource(r.id),
                          )
                        }
                      />
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}

        <form
          aria-labelledby={resFormId}
          onSubmit={(e) => void handleAddResource(e)}
          className="mt-4 space-y-3 border-t border-[var(--border)] pt-4"
        >
          <h3 id={resFormId} className="focus-section-label">
            Add resource link
          </h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1.2fr_2fr_150px_auto]">
            <div>
              <label htmlFor={resTitleId} className="section-lbl mb-1 block">
                Title
              </label>
              <input
                autoComplete="off"
                id={resTitleId}
                type="text"
                className="focus-input"
                placeholder="Course notes"
                value={resTitle}
                onChange={(e) => setResTitle(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor={resUrlId} className="section-lbl mb-1 block">
                URL
              </label>
              <input
                autoComplete="off"
                id={resUrlId}
                type="url"
                className="focus-input"
                placeholder="https://..."
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={resUrl}
                onChange={(e) => setResUrl(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor={resTypeId} className="section-lbl mb-1 block">
                Type
              </label>
              {resType === "__custom__" ? (
                <div className="flex items-center gap-1">
                  <input
                    autoComplete="off"
                    id={resTypeId}
                    type="text"
                    autoFocus
                    className="focus-input flex-1 min-w-0"
                    placeholder="Custom type…"
                    value={resCustomType}
                    onChange={(e) => setResCustomType(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="focus-btn-quiet shrink-0 px-2"
                    data-tip="Back to preset types"
                    aria-label="Back to preset types"
                    onClick={() => {
                      setResType("link");
                      setResCustomType("");
                    }}
                  >
                    ×
                  </button>
                </div>
              ) : (
                <select
                  id={resTypeId}
                  className="focus-input"
                  value={resType}
                  onChange={(e) => setResType(e.target.value)}
                >
                  <option value="link">Link</option>
                  <option value="video">Video</option>
                  <option value="youtube">YouTube</option>
                  <option value="book">Book</option>
                  <option value="doc">Doc</option>
                  <option value="__custom__">Custom…</option>
                </select>
              )}
            </div>
            <div className="flex items-end">
              <button type="submit" className="focus-btn w-full md:w-auto">
                + Add link
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
