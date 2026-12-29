import { Segmented } from "../../../components/Segmented";
import type {
  AppearanceSettings,
  DensityMode,
  DesktopPrefs,
  SidebarStyleMode,
  SurfaceContrastMode,
  TimerFontId,
  UiFontId,
  UpdateAppearanceInput,
} from "../../../types";

const UI_FONT_OPTIONS: readonly {
  id: UiFontId;
  label: string;
  description: string;
  fontFamily: string;
}[] = [
  {
    id: "inter",
    label: "Inter",
    description: "Clean neutral sans",
    fontFamily: '"Inter", system-ui, -apple-system, sans-serif',
  },
  {
    id: "plus-jakarta-sans",
    label: "Plus Jakarta Sans",
    description: "Warm geometric sans",
    fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
  },
  {
    id: "nunito",
    label: "Nunito",
    description: "Soft rounded sans",
    fontFamily: '"Nunito", system-ui, -apple-system, sans-serif',
  },
  {
    id: "lora",
    label: "Lora",
    description: "Editorial serif",
    fontFamily: '"Lora", Georgia, "Times New Roman", serif',
  },
  {
    id: "system",
    label: "System",
    description: "Native OS default",
    fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  },
];

const TIMER_FONT_OPTIONS: readonly {
  id: TimerFontId;
  label: string;
  fontFamily: string;
}[] = [
  {
    id: "jetbrains-mono",
    label: "JetBrains Mono",
    fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: "ibm-plex-mono",
    label: "IBM Plex Mono",
    fontFamily: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: "match-ui",
    label: "Match UI font",
    fontFamily: "var(--font-sans)",
  },
];

const DENSITY_OPTIONS: readonly { id: DensityMode; label: string }[] = [
  { id: "compact", label: "Compact" },
  { id: "comfortable", label: "Comfortable" },
  { id: "spacious", label: "Spacious" },
];

const CONTRAST_OPTIONS: readonly { id: SurfaceContrastMode; label: string }[] = [
  { id: "soft", label: "Soft" },
  { id: "default", label: "Default" },
  { id: "crisp", label: "Crisp" },
];

const SIDEBAR_STYLE_OPTIONS: readonly { id: SidebarStyleMode; label: string }[] = [
  { id: "tinted", label: "Tinted" },
  { id: "flat", label: "Flat" },
];

export interface DisplaySettingsViewProps {
  appearance: AppearanceSettings;
  desktopPrefs: DesktopPrefs | null;
  busyDesktop: boolean;
  onUpdateAppearance: (patch: UpdateAppearanceInput) => void;
  onUpdateDesktopPref: (patch: Partial<DesktopPrefs>) => Promise<void>;
}

export function DisplaySettingsView({
  appearance,
  desktopPrefs,
  busyDesktop,
  onUpdateAppearance,
  onUpdateDesktopPref,
}: DisplaySettingsViewProps) {
  const isCustomDisplay =
    appearance.uiFont !== "inter" ||
    appearance.timerFont !== "jetbrains-mono" ||
    appearance.density !== "comfortable" ||
    appearance.surfaceContrast !== "default" ||
    appearance.sidebarStyle !== "tinted";

  function handleResetDisplayDefaults() {
    onUpdateAppearance({
      uiFont: "inter",
      timerFont: "jetbrains-mono",
      density: "comfortable",
      surfaceContrast: "default",
      sidebarStyle: "tinted",
    });
  }

  return (
    <div className="focus-display-view">
      <section className="focus-display-group" aria-label="Typography">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h2 className="focus-settings-heading !mb-0">Typography</h2>
          {isCustomDisplay && (
            <button
              type="button"
              className="focus-btn-quiet"
              onClick={handleResetDisplayDefaults}
            >
              Reset display defaults
            </button>
          )}
        </div>

        <div>
          <span className="block section-lbl mb-2">UI font</span>
          <div className="focus-font-grid" role="group" aria-label="UI font">
            {UI_FONT_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className="focus-font-card"
                aria-pressed={appearance.uiFont === option.id}
                style={{ fontFamily: option.fontFamily }}
                onClick={() => onUpdateAppearance({ uiFont: option.id })}
              >
                <span className="focus-font-card-head">
                  <span className="focus-font-card-name">{option.label}</span>
                  <span className="focus-font-card-desc">{option.description}</span>
                </span>
                <span className="focus-font-card-preview">Focus on what matters — 25:00</span>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4">
          <span className="block section-lbl mb-2">Timer clock font</span>
          <div className="focus-timer-font-grid" role="group" aria-label="Timer clock font">
            {TIMER_FONT_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className="focus-font-card"
                aria-pressed={appearance.timerFont === option.id}
                style={{ fontFamily: option.fontFamily }}
                onClick={() => onUpdateAppearance({ timerFont: option.id })}
              >
                <span className="focus-font-card-name">{option.label}</span>
                <span className="focus-font-card-clock">25:00</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="focus-settings-divider" aria-label="Layout and surfaces">
        <h2 className="focus-settings-heading">Layout &amp; surfaces</h2>
        <div className="focus-display-controls">
          <div className="focus-display-control-row">
            <span className="section-lbl">Interface density</span>
            <Segmented
              label="Interface density"
              options={DENSITY_OPTIONS}
              value={appearance.density}
              onChange={(density) => onUpdateAppearance({ density })}
            />
          </div>

          <div className="focus-display-control-row">
            <span className="section-lbl">Surface contrast</span>
            <Segmented
              label="Surface contrast"
              options={CONTRAST_OPTIONS}
              value={appearance.surfaceContrast}
              onChange={(surfaceContrast) => onUpdateAppearance({ surfaceContrast })}
            />
          </div>

          <div className="focus-display-control-row">
            <span className="section-lbl">Sidebar style</span>
            <Segmented
              label="Sidebar style"
              options={SIDEBAR_STYLE_OPTIONS}
              value={appearance.sidebarStyle}
              onChange={(sidebarStyle) => onUpdateAppearance({ sidebarStyle })}
            />
          </div>
        </div>
      </section>

      <section className="focus-settings-divider" aria-label="Interface zoom">
        <h2 className="focus-settings-heading">Interface zoom</h2>
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="section-lbl">Size of text and buttons</span>
          <span className="text-[0.75rem] text-[var(--muted)]">Ctrl and + or −</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="focus-btn"
            aria-label="Zoom out"
            disabled={busyDesktop || !desktopPrefs || desktopPrefs.zoomFactor <= 0.8}
            onClick={() =>
              void onUpdateDesktopPref({
                zoomFactor: Math.round(((desktopPrefs?.zoomFactor ?? 1) - 0.1) * 10) / 10,
              })
            }
          >
            −
          </button>
          <span className="text-[0.875rem] font-medium tabular-nums min-w-[3.5rem] text-center">
            {Math.round((desktopPrefs?.zoomFactor ?? 1) * 100)}%
          </span>
          <button
            type="button"
            className="focus-btn"
            aria-label="Zoom in"
            disabled={busyDesktop || !desktopPrefs || desktopPrefs.zoomFactor >= 1.5}
            onClick={() =>
              void onUpdateDesktopPref({
                zoomFactor: Math.round(((desktopPrefs?.zoomFactor ?? 1) + 0.1) * 10) / 10,
              })
            }
          >
            +
          </button>
          {desktopPrefs && Math.abs(desktopPrefs.zoomFactor - 1.0) > 0.01 && (
            <button
              type="button"
              className="focus-btn"
              disabled={busyDesktop}
              onClick={() => void onUpdateDesktopPref({ zoomFactor: 1.0 })}
            >
              Reset
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
