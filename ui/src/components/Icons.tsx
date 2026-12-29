import type { CSSProperties, SVGProps } from "react";
import type { AppScreen } from "../types";

const BASE_SVG_PROPS: SVGProps<SVGSVGElement> = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
};

export function ContrastThemeIcon({ size = 15, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} className={className} {...BASE_SVG_PROPS}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function FullscreenIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} {...BASE_SVG_PROPS} strokeWidth={1.8}>
      <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
    </svg>
  );
}

export function CloseIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} {...BASE_SVG_PROPS} strokeWidth={1.8}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function SnowflakeFreezeIcon({
  size = 14,
  className,
  style,
}: {
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg width={size} height={size} className={className} style={style} {...BASE_SVG_PROPS}>
      <path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93L4.93 19.07" />
      <path d="M10 4l2 2 2-2M10 20l2-2 2 2M4 10l2 2-2 2M20 10l-2 2 2 2" />
    </svg>
  );
}

export function FlameIcon({ size = 14, style }: { size?: number; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} style={style} {...BASE_SVG_PROPS}>
      <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
    </svg>
  );
}

export function FloatingWidgetIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} {...BASE_SVG_PROPS} strokeWidth={1.8}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <rect x="12" y="10" width="7" height="7" rx="1" />
    </svg>
  );
}

export function SettingsGearIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} {...BASE_SVG_PROPS} strokeWidth={2}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

export function WindowMinimizeIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <line x1="2" y1="6" x2="10" y2="6" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

export function WindowMaximizeIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <rect x="2" y="2" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

export function WindowCloseIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

export function SearchIcon({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} className={className} {...BASE_SVG_PROPS}>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </svg>
  );
}

export function SidebarToggleIcon({
  direction,
  size = 15,
}: {
  direction: "collapse" | "expand";
  size?: number;
}) {
  return (
    <svg width={size} height={size} {...BASE_SVG_PROPS}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
      <path d={direction === "collapse" ? "M15 10l-2 2 2 2" : "M13 10l2 2-2 2"} />
    </svg>
  );
}

export function NavIcon({ id }: { id: AppScreen }) {
  switch (id) {
    case "today":
      return (
        <svg className="w-4 h-4 shrink-0" {...BASE_SVG_PROPS}>
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="5" />
          <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case "roadmaps":
      return (
        <svg className="w-4 h-4 shrink-0" {...BASE_SVG_PROPS}>
          <circle cx="6" cy="18" r="2.5" />
          <circle cx="18" cy="6" r="2.5" />
          <path d="M8.5 18H14a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h5.5" />
        </svg>
      );
    case "timetable":
      return (
        <svg className="w-4 h-4 shrink-0" {...BASE_SVG_PROPS}>
          <rect x="3" y="4.5" width="18" height="16" rx="2" />
          <path d="M8 2.5v4" />
          <path d="M16 2.5v4" />
          <path d="M3 9.5h18" />
          <path d="M7 13h4" />
          <path d="M13 13h4" />
          <path d="M7 16.5h7" />
        </svg>
      );
    case "analytics":
      return (
        <svg className="w-4 h-4 shrink-0" {...BASE_SVG_PROPS}>
          <path d="M3 17l6-6 4 4 8-8" />
          <path d="M16 7h5v5" />
        </svg>
      );
    case "logs":
      return (
        <svg className="w-4 h-4 shrink-0" {...BASE_SVG_PROPS}>
          <rect x="4" y="3" width="16" height="18" rx="2" />
          <path d="M8.5 3v18" />
          <path d="M11.5 8h5.5" />
          <path d="M11.5 12h5.5" />
          <path d="M11.5 16h3.5" />
        </svg>
      );
    case "settings":
      return (
        <svg className="w-4 h-4 shrink-0" {...BASE_SVG_PROPS}>
          <path d="M4 7h9" />
          <path d="M17 7h3" />
          <circle cx="15" cy="7" r="2" />
          <path d="M4 12h3" />
          <path d="M11 12h9" />
          <circle cx="9" cy="12" r="2" />
          <path d="M4 17h11" />
          <path d="M19 17h1" />
          <circle cx="17" cy="17" r="2" />
        </svg>
      );
  }
}

export function DocIcon({
  size = 14,
  filled = false,
  strokeWidth = 1.7,
}: {
  size?: number;
  filled?: boolean;
  strokeWidth?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      {...BASE_SVG_PROPS}
      fill={filled ? "currentColor" : "none"}
      fillOpacity={filled ? 0.16 : 0}
      strokeWidth={strokeWidth}
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="8" y1="13" x2="16" y2="13" />
      <line x1="8" y1="17" x2="13" y2="17" />
    </svg>
  );
}

export function LinkIcon({ size = 14, strokeWidth = 1.8 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} {...BASE_SVG_PROPS} strokeWidth={strokeWidth}>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

export function ResourceTypeIcon({ type, size = 12 }: { type: string; size?: number }) {
  const kind = type.trim().toLowerCase();
  if (kind === "youtube") {
    return (
      <svg width={size} height={size} {...BASE_SVG_PROPS} strokeWidth={1.9}>
        <rect x="2.5" y="5" width="19" height="14" rx="4" />
        <polygon points="10 9 16 12 10 15 10 9" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (kind === "video") {
    return (
      <svg width={size} height={size} {...BASE_SVG_PROPS} strokeWidth={1.9}>
        <polygon points="6 4 20 12 6 20 6 4" />
      </svg>
    );
  }
  if (kind === "book") {
    return (
      <svg width={size} height={size} {...BASE_SVG_PROPS} strokeWidth={1.9}>
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      </svg>
    );
  }
  if (kind === "doc") {
    return <DocIcon size={size} strokeWidth={1.9} />;
  }
  if (kind === "link") {
    return <LinkIcon size={size} strokeWidth={1.9} />;
  }
  return (
    <svg width={size} height={size} {...BASE_SVG_PROPS} strokeWidth={1.9}>
      <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
      <line x1="7" y1="7" x2="7.01" y2="7" />
    </svg>
  );
}

export function PinIcon({ filled = false }: { filled?: boolean }) {
  return (
    <svg width={16} height={16} {...BASE_SVG_PROPS} fill={filled ? "currentColor" : "none"}>
      <path d="M9 4h6l-1 6 3 3v2H7v-2l3-3-1-6z" />
      <path d="M12 15v5" />
    </svg>
  );
}

const lineIcon = (path: string) =>
  function LineIcon({ size = 16, strokeWidth }: { size?: number; strokeWidth?: number }) {
    return (
      <svg
        width={size}
        height={size}
        {...BASE_SVG_PROPS}
        strokeWidth={strokeWidth ?? BASE_SVG_PROPS.strokeWidth}
      >
        <path d={path} />
      </svg>
    );
  };

export const ExportIcon = lineIcon("M12 4v11M8 11l4 4 4-4M5 19h14");
export const ArchiveIcon = lineIcon("M4 5h16v4H4zM6 9v10h12V9M10 13h4");
export const RestoreIcon = lineIcon("M4 5v5h5M4.6 10a8 8 0 1 1-.3 4.5");
export const TrashIcon = lineIcon("M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5");
export const EditIcon = lineIcon("M4 20l1-4L16 5l3 3L8 19zM13.5 7.5l3 3");
export const ArrowUpIcon = lineIcon("M12 19V5M6 11l6-6 6 6");
export const ArrowDownIcon = lineIcon("M12 5v14M6 13l6 6 6-6");
export const ChevronDownIcon = lineIcon("M6 9l6 6 6-6");
export const ChevronUpIcon = lineIcon("M18 15l-6-6-6 6");

export function MoreIcon() {
  return (
    <svg width={16} height={16} {...BASE_SVG_PROPS} strokeWidth={3}>
      <path d="M5 12h.01M12 12h.01M19 12h.01" />
    </svg>
  );
}
