import type { CSSProperties } from "react";
import type { TimerFontId } from "../../../types";
import {
  getBuiltinTheme,
  type CoreColorTokenKey,
  type SwatchTokenKey,
} from "../../../utils/builtinThemes";
import {
  contrastGrade,
  contrastRatio,
  ensureContrastOnCanvas,
  parseHexRgb,
  pickReadableInk,
} from "../../../utils/contrast";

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

const TIMER_FONT_STACKS: Record<TimerFontId, string> = {
  "jetbrains-mono": '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  "ibm-plex-mono": '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  "match-ui": "var(--font-sans)",
};

export interface LiveColorPreviewPanelProps {
  name: string;
  base: "dark" | "light";
  colors: Record<CoreColorTokenKey, string>;
  swatches: Record<SwatchTokenKey, string>;
  fallbackColors?: Record<CoreColorTokenKey, string>;
  fallbackSwatches?: Record<SwatchTokenKey, string>;
  timerFont?: TimerFontId;
}

type PreviewCssVars = CSSProperties & Record<string, string>;

interface ContrastReadout {
  testId: string;
  label: string;
  ratioText: string;
  grade: "AAA" | "AA" | "Low" | "Invalid";
}

function validHexOr(raw: string | undefined, fallback: string): string {
  if (raw && parseHexRgb(raw) !== null) return raw.trim().toUpperCase();
  return fallback;
}

function computeContrast(
  testId: string,
  label: string,
  fgHex: string,
  bgHex: string,
): ContrastReadout {
  if (parseHexRgb(fgHex) === null || parseHexRgb(bgHex) === null) {
    return {
      testId,
      label,
      ratioText: "—",
      grade: "Invalid",
    };
  }
  const ratio = contrastRatio(fgHex, bgHex);
  return {
    testId,
    label,
    ratioText: `${ratio.toFixed(1)}:1`,
    grade: contrastGrade(ratio),
  };
}

export function LiveColorPreviewPanel({
  name,
  base,
  colors,
  swatches,
  fallbackColors,
  fallbackSwatches,
  timerFont,
}: LiveColorPreviewPanelProps) {
  const defaults = getBuiltinTheme(base) ?? getBuiltinTheme("dark")!;

  const resolveCore = (key: CoreColorTokenKey) =>
    validHexOr(colors[key], fallbackColors?.[key] ?? defaults.colors[key]);
  const resolveSwatch = (key: SwatchTokenKey) =>
    validHexOr(swatches[key], fallbackSwatches?.[key] ?? defaults.swatches[key]);

  const canvasBg = resolveCore("--canvas-bg");
  const sidebarBg = resolveCore("--sidebar-bg");
  const sidebarActive = resolveCore("--sidebar-active");
  const surface = resolveCore("--surface");
  const surfaceHover = resolveCore("--surface-hover");
  const borderSubtle = resolveCore("--border-subtle");
  const borderStrong = resolveCore("--border-strong");
  const textPrimary = resolveCore("--text-primary");
  const textSecondary = resolveCore("--text-secondary");
  const textMuted = resolveCore("--text-muted");
  const accent = resolveCore("--accent");
  const accentInk = pickReadableInk(accent);

  const resolvedSwatches = SWATCH_KEYS.reduce(
    (acc, key) => {
      acc[key] = resolveSwatch(key);
      return acc;
    },
    {} as Record<SwatchTokenKey, string>,
  );

  // Validate raw user-typed hex inputs before computing contrast so partial strings never show 21:1 AAA.
  const rawCanvas = colors["--canvas-bg"];
  const rawTextPrimary = colors["--text-primary"];
  const rawTextMuted = colors["--text-muted"];
  const rawAccent = colors["--accent"];

  const accentInkCheck: ContrastReadout =
    parseHexRgb(rawAccent) === null
      ? {
          testId: "contrast-accent-ink",
          label: "Accent Button Ink",
          ratioText: "—",
          grade: "Invalid",
        }
      : computeContrast(
          "contrast-accent-ink",
          "Accent Button Ink",
          pickReadableInk(rawAccent),
          rawAccent,
        );

  const contrastChecks: ContrastReadout[] = [
    computeContrast("contrast-primary-text", "Primary Text", rawTextPrimary, rawCanvas),
    computeContrast("contrast-muted-text", "Muted Text", rawTextMuted, rawCanvas),
    accentInkCheck,
    computeContrast("contrast-accent-canvas", "Accent on Canvas", rawAccent, rawCanvas),
  ];

  // Match the app's real --accent-fg derivation for timer digits inside the preview.
  const rawAccentCanvasValid = parseHexRgb(rawAccent) !== null && parseHexRgb(rawCanvas) !== null;
  const accentFg = rawAccentCanvasValid
    ? ensureContrastOnCanvas(accent, canvasBg, textPrimary, 4.5)
    : accent;

  const previewStyle: PreviewCssVars = {
    "--preview-canvas": canvasBg,
    "--preview-sidebar": sidebarBg,
    "--preview-sidebar-active": sidebarActive,
    "--preview-surface": surface,
    "--preview-surface-hover": surfaceHover,
    "--preview-border": borderSubtle,
    "--preview-border-strong": borderStrong,
    "--preview-text": textPrimary,
    "--preview-text-secondary": textSecondary,
    "--preview-text-muted": textMuted,
    "--preview-accent": accent,
    "--preview-accent-fg": accentFg,
    "--preview-accent-ink": accentInk,
    "--preview-danger": base === "light" ? "#B03024" : "#E5645F",
    "--preview-timer-font": timerFont ? TIMER_FONT_STACKS[timerFont] : "var(--font-timer)",
    "--preview-heat-0": `color-mix(in srgb, ${surface} 70%, ${borderSubtle})`,
    "--preview-heat-1": `color-mix(in srgb, ${accent} 25%, ${surface})`,
    "--preview-heat-2": `color-mix(in srgb, ${accent} 50%, ${surface})`,
    "--preview-heat-3": `color-mix(in srgb, ${accent} 75%, ${surface})`,
    "--preview-heat-4": accent,
    "--preview-swatch-1": resolvedSwatches["--swatch-1"],
    "--preview-swatch-2": resolvedSwatches["--swatch-2"],
    "--preview-swatch-3": resolvedSwatches["--swatch-3"],
    "--preview-swatch-4": resolvedSwatches["--swatch-4"],
    "--preview-swatch-5": resolvedSwatches["--swatch-5"],
    "--preview-swatch-6": resolvedSwatches["--swatch-6"],
    "--preview-swatch-7": resolvedSwatches["--swatch-7"],
    "--preview-swatch-8": resolvedSwatches["--swatch-8"],
  };

  return (
    <section
      className="focus-studio-preview"
      aria-label="Live color preview"
      style={previewStyle}
    >
      <div className="focus-studio-preview-head">
        <span className="focus-studio-preview-title">
          {name.trim() || "Untitled theme"}
        </span>
        <span className="focus-studio-preview-base">
          {base === "light" ? "Light" : "Dark"} preview
        </span>
      </div>

      <div className="focus-studio-workspace">
        <aside className="focus-studio-mini-sidebar" aria-hidden="true">
          <div className="focus-studio-mini-brand">Focus</div>
          <div className="focus-studio-mini-nav" data-active="true">
            <span className="focus-studio-mini-nav-bar" />
            Today
          </div>
          <div className="focus-studio-mini-nav">Roadmaps</div>
          <div className="focus-studio-mini-nav">Timetable</div>
          <div className="focus-studio-mini-nav">Analytics</div>
        </aside>

        <div className="focus-studio-mini-main">
          <div className="focus-studio-mini-timer-row">
            <div>
              <div className="focus-studio-mini-eyebrow">Focus session</div>
              <div className="focus-studio-mini-clock">25:00</div>
            </div>
            <div className="focus-studio-mini-buttons">
              <span className="focus-studio-btn-primary">Start focus</span>
              <span className="focus-studio-btn-secondary">Pause</span>
            </div>
          </div>

          <div className="focus-studio-mini-card">
            <div className="focus-studio-mini-check-row">
              <span className="focus-studio-mini-checkbox" data-checked="true" aria-hidden="true">
                <svg viewBox="0 0 12 12" fill="none">
                  <path
                    d="M2.5 6.2 5 8.7 9.5 3.4"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <span className="focus-studio-mini-task-done">Finish chapter summary</span>
            </div>
            <div className="focus-studio-mini-check-row">
              <span className="focus-studio-mini-checkbox" data-checked="false" aria-hidden="true" />
              <span className="focus-studio-mini-task">Review spaced-repetition cards</span>
            </div>
          </div>

          <div className="focus-studio-mini-section">
            <div className="focus-studio-mini-label">Focus rhythm</div>
            <div className="focus-studio-mini-heat">
              {[0, 1, 2, 3, 4].map((level) => (
                <span
                  key={level}
                  data-preview-heat={level}
                  className="focus-studio-mini-heat-cell"
                  style={{ backgroundColor: `var(--preview-heat-${level})` }}
                />
              ))}
            </div>
          </div>

          <div className="focus-studio-mini-section">
            <div className="focus-studio-mini-label">Swatches</div>
            <div className="focus-studio-mini-swatches">
              {SWATCH_KEYS.map((key, idx) => (
                <span
                  key={key}
                  data-preview-swatch={key}
                  className="focus-studio-mini-swatch"
                  title={`Swatch ${idx + 1}: ${resolvedSwatches[key]}`}
                  style={{
                    backgroundColor: `var(--preview-swatch-${idx + 1})`,
                    color: pickReadableInk(resolvedSwatches[key]),
                  }}
                >
                  {idx + 1}
                </span>
              ))}
            </div>
          </div>

          <pre className="focus-studio-mini-code" aria-hidden="true">
            <code>
              <span style={{ color: "var(--preview-accent-fg)", fontWeight: 500 }}>const</span>{" "}
              <span style={{ color: "var(--preview-swatch-1)" }}>plan</span>
              <span style={{ color: "var(--preview-text-muted)" }}>:</span>{" "}
              <span style={{ color: "var(--preview-swatch-3)" }}>FocusPlan</span>{" "}
              <span style={{ color: "var(--preview-text-muted)" }}>=</span>{" "}
              {"{\n  "}
              <span style={{ color: "var(--preview-swatch-2)" }}>minutes</span>
              <span style={{ color: "var(--preview-text-muted)" }}>:</span>{" "}
              <span style={{ color: "var(--preview-swatch-7)" }}>25</span>
              <span style={{ color: "var(--preview-text-muted)" }}>,</span>
              {"\n  "}
              <span style={{ color: "var(--preview-swatch-2)" }}>topic</span>
              <span style={{ color: "var(--preview-text-muted)" }}>:</span>{" "}
              <span style={{ color: "var(--preview-swatch-5)" }}>"Deep work"</span>
              {"\n}; "}
              <span style={{ color: "var(--preview-text-muted)", fontStyle: "italic" }}>// active</span>
            </code>
          </pre>
        </div>
      </div>

      <div className="focus-studio-contrast">
        <div className="focus-studio-contrast-title">Contrast check (WCAG 2.1)</div>
        <div className="focus-studio-contrast-grid">
          {contrastChecks.map((check) => (
            <div
              key={check.testId}
              data-testid={check.testId}
              data-grade={check.grade}
              className="focus-studio-contrast-pill"
            >
              <span className="focus-studio-contrast-label">{check.label}</span>
              <span className="focus-studio-contrast-meta">
                <span className="tabular-nums">{check.ratioText}</span>
                <span className="focus-studio-contrast-grade" data-grade={check.grade}>
                  {check.grade}
                </span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
