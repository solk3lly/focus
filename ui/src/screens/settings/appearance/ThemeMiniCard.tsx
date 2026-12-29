import type { CSSProperties } from "react";
import type { SwatchTokenKey } from "../../../utils/builtinThemes";
import { pickReadableInk } from "../../../utils/contrast";

const SWATCH_KEYS: readonly SwatchTokenKey[] = [
  "--swatch-1",
  "--swatch-2",
  "--swatch-3",
  "--swatch-4",
  "--swatch-5",
  "--swatch-6",
  "--swatch-7",
  "--swatch-8",
];

export interface ThemeCardItem {
  id: string;
  name: string;
  base: "dark" | "light";
  isCustom: boolean;
  author?: string | null;
  colors: Record<string, string>;
  swatches: Record<string, string>;
}

interface ThemeMiniCardProps {
  theme: ThemeCardItem;
  isActive: boolean;
  isPreviewing: boolean;
  onSelect: (themeId: string) => void;
  onEdit?: (themeId: string) => void;
  onDuplicate?: (themeId: string) => void;
}

type CardCssVars = CSSProperties & Record<string, string>;

export function ThemeMiniCard({
  theme,
  isActive,
  isPreviewing,
  onSelect,
  onEdit,
  onDuplicate,
}: ThemeMiniCardProps) {
  const accent = theme.colors["--accent"];
  const cardStyle: CardCssVars = {
    "--card-canvas": theme.colors["--canvas-bg"],
    "--card-sidebar": theme.colors["--sidebar-bg"],
    "--card-active": theme.colors["--sidebar-active"],
    "--card-surface": theme.colors["--surface"],
    "--card-border": theme.colors["--border-subtle"],
    "--card-border-strong": theme.colors["--border-strong"],
    "--card-text": theme.colors["--text-primary"],
    "--card-muted": theme.colors["--text-muted"],
    "--card-accent": accent,
    "--card-accent-ink": pickReadableInk(accent),
  };

  const badgeLabel = isPreviewing ? "Previewing" : isActive ? "Active" : null;
  const showCustomActions = theme.isCustom && (Boolean(onEdit) || Boolean(onDuplicate));

  return (
    <article
      className="focus-theme-card"
      data-theme-id={theme.id}
      data-base={theme.base}
      data-active={isActive}
      data-previewing={isPreviewing}
      style={cardStyle}
    >
      <button
        type="button"
        className="focus-theme-card-select"
        aria-pressed={isPreviewing || isActive}
        onClick={() => onSelect(theme.id)}
      >
        <div className="focus-theme-mini" aria-hidden="true">
          <div className="focus-theme-mini-sidebar">
            <span className="focus-theme-mini-nav" data-active="true" />
            <span className="focus-theme-mini-nav" />
            <span className="focus-theme-mini-nav" />
            <span className="focus-theme-mini-nav" />
          </div>
          <div className="focus-theme-mini-main">
            <div className="focus-theme-mini-head">
              <span className="focus-theme-mini-clock">25:00</span>
              <span className="focus-theme-mini-pill">Focus</span>
            </div>
            <div className="focus-theme-mini-row">
              <span className="focus-theme-mini-dot" />
              <span className="focus-theme-mini-line" />
              <span className="focus-theme-mini-line focus-theme-mini-line-short" />
            </div>
          </div>
        </div>

        <div className="focus-theme-card-meta">
          <div className="focus-theme-card-title-row">
            <span className="focus-theme-card-name">{theme.name}</span>
            <span className="focus-theme-card-badges">
              {badgeLabel && <span className="focus-theme-card-badge">{badgeLabel}</span>}
              <span className="focus-theme-card-tag">{theme.base === "light" ? "Light" : "Dark"}</span>
            </span>
          </div>
          <div className="focus-theme-card-swatches" aria-hidden="true">
            {SWATCH_KEYS.map((key) => (
              <span
                key={key}
                data-theme-swatch={key}
                className="focus-theme-card-swatch"
                style={{ backgroundColor: theme.swatches[key] }}
              />
            ))}
          </div>
        </div>
      </button>

      {showCustomActions && (
        <div className="focus-theme-card-actions">
          {onEdit && (
            <button
              type="button"
              className="focus-btn-quiet"
              aria-label={`Edit ${theme.name}`}
              onClick={() => onEdit(theme.id)}
            >
              Edit
            </button>
          )}
          {onDuplicate && (
            <button
              type="button"
              className="focus-btn-quiet"
              aria-label={`Duplicate ${theme.name}`}
              onClick={() => onDuplicate(theme.id)}
            >
              Duplicate
            </button>
          )}
        </div>
      )}
    </article>
  );
}
