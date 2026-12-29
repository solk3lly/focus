import type { MilestoneWithTopics, ResourceRecord, RoadmapSummary } from "../../types";
import { fileSlug, formatError } from "../../utils/format";
import { saveMarkdown } from "../../utils/saveMarkdown";
import type { Notify } from "../../utils/toasts";
import { MarkdownMath } from "../MarkdownMath";
import { ResourceTypeBadge } from "./ResourceTypeBadge";

interface RoadmapStudySheetProps {
  roadmap: RoadmapSummary;
  milestones: MilestoneWithTopics[];
  scratchpad: string;
  resources: ResourceRecord[];
  onOpenExternal: (url: string) => void;
  onEditTopicNotes: (topicId: string, milestoneTitle: string) => void;
  onNotify: Notify;
  onError: (message: string) => void;
}

export function RoadmapStudySheet({
  roadmap,
  milestones,
  scratchpad,
  resources,
  onOpenExternal,
  onEditTopicNotes,
  onNotify,
  onError,
}: RoadmapStudySheetProps) {
  const topicsWithNotesCount = milestones.reduce(
    (sum, ms) => sum + ms.topics.filter((t) => Boolean(t.notesMarkdown?.trim())).length,
    0,
  );
  const topicResourcesCount = milestones.reduce(
    (sum, ms) => sum + ms.topics.reduce((acc, t) => acc + t.resources.length, 0),
    0,
  );

  const handleExportStudySheet = async () => {
    try {
      const lines: string[] = [];
      lines.push(`# ${roadmap.name} — Study Sheet`);
      if (roadmap.description?.trim()) {
        lines.push("", roadmap.description.trim());
      }
      const padText = scratchpad.trim();
      if (padText) {
        lines.push("", "## Scratchpad", "", padText);
      }
      for (const [msIdx, ms] of milestones.entries()) {
        lines.push("", `## Milestone ${msIdx + 1}: ${ms.title}`);
        if (ms.objective?.trim()) {
          lines.push("", `> ${ms.objective.trim()}`);
        }
        for (const topic of ms.topics) {
          const mark = topic.done ? "[x]" : "[ ]";
          lines.push("", `### ${mark} ${topic.title}`);
          if (topic.notesMarkdown?.trim()) {
            lines.push("", topic.notesMarkdown.trim());
          }
          if (topic.resources.length > 0) {
            lines.push("", "**Resources:**");
            for (const res of topic.resources) {
              lines.push(`- [${res.title}](${res.url})`);
            }
          }
        }
      }
      if (resources.length > 0) {
        lines.push("", "## Roadmap Resources", "");
        for (const r of resources) {
          lines.push(`- [${r.title}](${r.url}) (${r.type})`);
        }
      }
      const md = `${lines.join("\n")}\n`;
      const fileName = `${fileSlug(roadmap.name)}-study-sheet.md`;
      const message = await saveMarkdown(fileName, md, `"${roadmap.name}" Study Sheet`);
      if (message) onNotify(message);
    } catch (err) {
      onError(formatError(err));
    }
  };

  return (
    <div className="space-y-8 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
        <p className="text-[0.8125rem] text-[var(--text-secondary)] tabular-nums">
          {milestones.length} milestones · {topicsWithNotesCount} topic note
          {topicsWithNotesCount === 1 ? "" : "s"} · {topicResourcesCount} topic link
          {topicResourcesCount === 1 ? "" : "s"}
        </p>
        <button
          type="button"
          className="focus-btn focus-btn-primary"
          onClick={() => void handleExportStudySheet()}
        >
          Export study sheet
        </button>
      </div>

      {scratchpad.trim() && (
        <section aria-label="Scratchpad notes" className="border-b border-[var(--border)] pb-6">
          <h2 className="focus-settings-heading">Scratchpad</h2>
          <MarkdownMath content={scratchpad.trim()} />
        </section>
      )}

      {resources.length > 0 && (
        <section aria-label="Roadmap resources" className="border-b border-[var(--border)] pb-6">
          <h2 className="focus-settings-heading">Roadmap Resources</h2>
          <ul className="mt-2 space-y-1.5">
            {resources.map((r) => (
              <li key={`sheet-res-${r.id}`} className="flex flex-wrap items-center gap-2 text-sm">
                <ResourceTypeBadge type={r.type} />
                <button
                  type="button"
                  className="text-[var(--text-primary)] hover:underline cursor-pointer text-left"
                  data-tip={r.url}
                  onClick={() => onOpenExternal(r.url)}
                >
                  ↗ {r.title}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {milestones.length === 0 ? (
        <p className="text-sm text-[var(--text-secondary)]">
          No milestones or topic notes yet. Switch to List to add milestones and open their notes.
        </p>
      ) : (
        milestones.map((ms, msIdx) => (
          <section
            key={`sheet-${ms.id}`}
            className="border-b border-[var(--border)] pb-6 last:border-b-0"
          >
            <div className="mb-3">
              <span className="text-[0.75rem] text-[var(--muted)]">Milestone {msIdx + 1}</span>
              <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                {ms.title}
              </h2>
              {ms.objective && (
                <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{ms.objective}</p>
              )}
            </div>

            <div className="space-y-4">
              {ms.topics.map((topic) => (
                <article
                  key={`sheet-topic-${topic.id}`}
                  className="border-l-2 border-[var(--border-strong)] pl-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-medium text-[var(--text-primary)]">
                      <span className="mr-2 text-xs text-[var(--muted)]">
                        {topic.done ? "✓" : "○"}
                      </span>
                      {topic.title}
                    </h3>
                    <button
                      type="button"
                      className="focus-btn-quiet"
                      onClick={() =>
                        onEditTopicNotes(topic.id, `Milestone ${msIdx + 1} · ${ms.title}`)
                      }
                    >
                      Edit
                    </button>
                  </div>

                  {topic.notesMarkdown?.trim() ? (
                    <div className="mt-2">
                      <MarkdownMath content={topic.notesMarkdown} />
                    </div>
                  ) : (
                    <p className="mt-1 text-[0.8125rem] text-[var(--text-secondary)]">
                      No notes recorded.
                    </p>
                  )}

                  {topic.resources.length > 0 && (
                    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                      {topic.resources.map((res, idx) => (
                        <li key={`${res.url}-${idx}`}>
                          <button
                            type="button"
                            className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline cursor-pointer"
                            data-tip={res.url}
                            onClick={() => onOpenExternal(res.url)}
                          >
                            ↗ {res.title}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
