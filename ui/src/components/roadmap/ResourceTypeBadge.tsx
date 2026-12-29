import { ResourceTypeIcon } from "../Icons";

export const PRESET_RESOURCE_TYPES = new Set(["link", "video", "youtube", "book", "doc"]);

export function ResourceTypeBadge({ type }: { type: string }) {
  return (
    <span className="section-lbl inline-flex min-w-[6.25rem] flex-none items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border)] px-2 py-0.5 text-[0.75rem]">
      <ResourceTypeIcon type={type} />
      <span className="truncate max-w-[6rem]">{type}</span>
    </span>
  );
}
