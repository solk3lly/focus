import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Segmented } from "../../../components/Segmented";
import type { AppearanceSettings, CustomThemeRecord, UpdateAppearanceInput } from "../../../types";
import { BUILTIN_THEMES, getBuiltinTheme, getThemeDisplayName } from "../../../utils/builtinThemes";
import { AccentOverrideStrip } from "./AccentOverrideStrip";
import { ThemeMiniCard, type ThemeCardItem } from "./ThemeMiniCard";

type ThemeFilter = "all" | "light" | "dark" | "custom";

const FILTER_OPTIONS: readonly { id: ThemeFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "custom", label: "Custom" },
];

interface ThemesGalleryViewProps {
  appearance: AppearanceSettings;
  customThemes: CustomThemeRecord[];
  previewThemeId: string | null;
  onSelectTheme: (themeId: string) => void;
  onPreviewTheme: (themeId: string | null) => void;
  onUpdateAppearance: (patch: UpdateAppearanceInput) => void;
  onEditCustomTheme?: (themeId: string) => void;
  onDuplicateCustomTheme?: (themeId: string) => void;
  onOpenStudio?: () => void;
}

export function ThemesGalleryView({
  appearance,
  customThemes,
  previewThemeId,
  onSelectTheme,
  onPreviewTheme,
  onUpdateAppearance,
  onEditCustomTheme,
  onDuplicateCustomTheme,
  onOpenStudio,
}: ThemesGalleryViewProps) {
  const [filter, setFilter] = useState<ThemeFilter>("all");
  const [previewMode, setPreviewMode] = useState(false);

  const defaultDarkSelectId = useId();
  const defaultLightSelectId = useId();

  const previewThemeIdRef = useRef(previewThemeId);
  previewThemeIdRef.current = previewThemeId;
  const onPreviewThemeRef = useRef(onPreviewTheme);
  onPreviewThemeRef.current = onPreviewTheme;

  useEffect(() => {
    return () => {
      if (previewThemeIdRef.current !== null) {
        onPreviewThemeRef.current(null);
      }
    };
  }, []);

  useEffect(() => {
    if (previewThemeId === null) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector("dialog[open]") !== null) return;
      if (document.activeElement instanceof HTMLSelectElement) return;
      onPreviewThemeRef.current(null);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [previewThemeId]);

  const allThemes = useMemo<ThemeCardItem[]>(() => {
    const builtins: ThemeCardItem[] = BUILTIN_THEMES.map((theme) => ({
      id: theme.id,
      name: theme.name,
      base: theme.base,
      isCustom: false,
      colors: { ...theme.colors },
      swatches: { ...theme.swatches },
    }));
    const customs: ThemeCardItem[] = customThemes.map((theme) => {
      const baseDefaults = getBuiltinTheme(theme.base) ?? getBuiltinTheme("dark")!;
      return {
        id: theme.id,
        name: theme.name,
        base: theme.base,
        isCustom: true,
        author: theme.author,
        colors: { ...baseDefaults.colors, ...theme.colors },
        swatches: { ...baseDefaults.swatches, ...theme.swatches },
      };
    });
    return [...builtins, ...customs];
  }, [customThemes]);

  const themeById = useMemo(
    () => new Map(allThemes.map((theme) => [theme.id, theme])),
    [allThemes],
  );

  const filteredThemes = useMemo(() => {
    if (filter === "all") return allThemes;
    if (filter === "custom") return allThemes.filter((theme) => theme.isCustom);
    return allThemes.filter((theme) => theme.base === filter);
  }, [allThemes, filter]);

  const darkThemes = useMemo(
    () => allThemes.filter((theme) => theme.base === "dark"),
    [allThemes],
  );
  const lightThemes = useMemo(
    () => allThemes.filter((theme) => theme.base === "light"),
    [allThemes],
  );

  const activeTheme = themeById.get(appearance.activeThemeId) ?? themeById.get("dark")!;
  const displayedTheme = (previewThemeId ? themeById.get(previewThemeId) : undefined) ?? activeTheme;
  const previewThemeName = previewThemeId ? getThemeDisplayName(previewThemeId, customThemes) : "";

  function handleCardClick(themeId: string) {
    const isAlreadyActiveWithoutOverride =
      themeId === appearance.activeThemeId && appearance.accentOverride === null;
    if (previewMode) {
      if (isAlreadyActiveWithoutOverride) {
        if (previewThemeId !== null) onPreviewTheme(null);
        return;
      }
      onPreviewTheme(themeId);
    } else {
      if (isAlreadyActiveWithoutOverride) return;
      onSelectTheme(themeId);
    }
  }

  function handleTogglePreviewMode(next: boolean) {
    setPreviewMode(next);
    if (!next && previewThemeId !== null) {
      onPreviewTheme(null);
    }
  }

  function handleApplyPreview() {
    if (previewThemeId === null) return;
    onSelectTheme(previewThemeId);
    onPreviewTheme(null);
  }

  function handleDarkDefaultChange(nextThemeId: string) {
    if (previewThemeId !== null) {
      onPreviewTheme(null);
    }
    if (activeTheme.base === "dark") {
      onSelectTheme(nextThemeId);
    } else {
      onUpdateAppearance({ defaultDarkThemeId: nextThemeId });
    }
  }

  function handleLightDefaultChange(nextThemeId: string) {
    if (previewThemeId !== null) {
      onPreviewTheme(null);
    }
    if (activeTheme.base === "light") {
      onSelectTheme(nextThemeId);
    } else {
      onUpdateAppearance({ defaultLightThemeId: nextThemeId });
    }
  }

  return (
    <div className="focus-themes-view">
      <div className="focus-themes-toolbar">
        <Segmented
          label="Filter themes"
          options={FILTER_OPTIONS}
          value={filter}
          onChange={setFilter}
        />

        <label className="focus-switch">
          <input
            type="checkbox"
            role="switch"
            className="focus-switch-input"
            checked={previewMode}
            onChange={(e) => handleTogglePreviewMode(e.target.checked)}
          />
          <span className="focus-switch-track" aria-hidden="true" />
          <span>Preview before applying</span>
        </label>
      </div>

      {filteredThemes.length > 0 ? (
        <div className="focus-theme-grid">
          {filteredThemes.map((theme) => (
            <ThemeMiniCard
              key={theme.id}
              theme={theme}
              isActive={theme.id === appearance.activeThemeId}
              isPreviewing={theme.id === previewThemeId}
              onSelect={handleCardClick}
              onEdit={onEditCustomTheme}
              onDuplicate={onDuplicateCustomTheme}
            />
          ))}
        </div>
      ) : (
        <div className="focus-empty-block flex flex-wrap items-center justify-between gap-3">
          <p className="text-[0.875rem] text-[var(--text-secondary)]">
            No custom themes yet. Create one in Theme Studio or import a .focustheme file.
          </p>
          {onOpenStudio && (
            <button
              type="button"
              className="focus-btn focus-btn-primary shrink-0"
              onClick={onOpenStudio}
            >
              Open Theme Studio
            </button>
          )}
        </div>
      )}

      <section className="focus-settings-divider" aria-label="Accent color override">
        <h3 className="focus-settings-heading">Accent color</h3>
        {previewThemeId !== null && (
          <p className="mb-2 text-[0.75rem] text-[var(--text-muted)]">
            Apply or cancel preview to change accent override.
          </p>
        )}
        <AccentOverrideStrip
          base={displayedTheme.base}
          themeAccentHex={displayedTheme.colors["--accent"]}
          accentOverride={previewThemeId ? null : appearance.accentOverride}
          disabled={previewThemeId !== null}
          onChangeAccentOverride={(next) => onUpdateAppearance({ accentOverride: next })}
        />
      </section>

      <section className="focus-settings-divider" aria-label="Quick toggle themes">
        <h3 className="focus-settings-heading">Dark and light toggle pair</h3>
        <div className="focus-theme-quick-pair">
          <div>
            <label htmlFor={defaultDarkSelectId} className="block section-lbl mb-1">
              Dark mode theme
            </label>
            <select
              id={defaultDarkSelectId}
              className="focus-input"
              value={appearance.defaultDarkThemeId}
              onChange={(e) => handleDarkDefaultChange(e.target.value)}
            >
              {darkThemes.map((theme) => (
                <option key={theme.id} value={theme.id}>
                  {theme.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor={defaultLightSelectId} className="block section-lbl mb-1">
              Light mode theme
            </label>
            <select
              id={defaultLightSelectId}
              className="focus-input"
              value={appearance.defaultLightThemeId}
              onChange={(e) => handleLightDefaultChange(e.target.value)}
            >
              {lightThemes.map((theme) => (
                <option key={theme.id} value={theme.id}>
                  {theme.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {previewThemeId !== null && (
        <div className="focus-preview-bar" role="status" aria-live="polite">
          <span className="focus-preview-bar-label">
            Previewing "{previewThemeName}"
          </span>
          <div className="focus-preview-bar-actions">
            <button type="button" className="focus-btn focus-btn-primary" onClick={handleApplyPreview}>
              Apply theme
            </button>
            <button
              type="button"
              className="focus-btn"
              data-tip="Cancel preview (Esc)"
              onClick={() => onPreviewTheme(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
