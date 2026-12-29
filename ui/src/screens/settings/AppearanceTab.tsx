import { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import { Segmented } from "../../components/Segmented";
import type {
  AppearancePreviewDraft,
  AppearanceSettings,
  CustomThemeRecord,
  DesktopPrefs,
  SaveCustomThemeInput,
  UpdateAppearanceInput,
} from "../../types";
import { DisplaySettingsView } from "./appearance/DisplaySettingsView";
import { ThemesGalleryView } from "./appearance/ThemesGalleryView";
import { ThemeStudioView } from "./appearance/ThemeStudioView";

type AppearanceSubView = "themes" | "studio" | "display";

const SUB_VIEW_OPTIONS: readonly { id: AppearanceSubView; label: string }[] = [
  { id: "themes", label: "Themes" },
  { id: "studio", label: "Theme Studio" },
  { id: "display", label: "Display" },
];

function slugifyFileName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "theme"}.focustheme`;
}

export interface AppearanceTabProps {
  appearance: AppearanceSettings;
  customThemes: CustomThemeRecord[];
  desktopPrefs: DesktopPrefs | null;
  busyDesktop: boolean;
  onUpdateDesktopPref: (patch: Partial<DesktopPrefs>) => Promise<void>;
  onUpdateAppearance: (patch: UpdateAppearanceInput) => void;
  onSelectTheme: (themeId: string, installedOverride?: CustomThemeRecord[]) => void;
  onRefreshThemes: () => Promise<CustomThemeRecord[]>;
  onPreviewChange: (draft: AppearancePreviewDraft | null) => void;
  previewActive?: boolean;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}

export function AppearanceTab({
  appearance,
  customThemes,
  desktopPrefs,
  busyDesktop,
  onUpdateDesktopPref,
  onUpdateAppearance,
  onSelectTheme,
  onRefreshThemes,
  onPreviewChange,
  previewActive,
  onNotify,
  onError,
}: AppearanceTabProps) {
  const [subView, setSubView] = useState<AppearanceSubView>("themes");
  const [previewThemeId, setPreviewThemeId] = useState<string | null>(null);
  const [previewResetToken, setPreviewResetToken] = useState(0);
  const [studioEditThemeId, setStudioEditThemeId] = useState<string | null>(null);
  const [studioDuplicateFromId, setStudioDuplicateFromId] = useState<string | null>(null);

  const previewActiveRef = useRef(false);
  const previewThemeIdRef = useRef(previewThemeId);
  previewThemeIdRef.current = previewThemeId;
  const prevActiveThemeIdRef = useRef(appearance.activeThemeId);
  const prevExternalPreviewActiveRef = useRef(previewActive);
  const onPreviewChangeRef = useRef(onPreviewChange);
  onPreviewChangeRef.current = onPreviewChange;

  useEffect(() => {
    return () => {
      if (previewActiveRef.current) {
        previewActiveRef.current = false;
        onPreviewChangeRef.current(null);
      }
    };
  }, []);

  useEffect(() => {
    if (prevExternalPreviewActiveRef.current && previewActive === false) {
      setPreviewThemeId(null);
      previewActiveRef.current = false;
      setPreviewResetToken((token) => token + 1);
    }
    prevExternalPreviewActiveRef.current = previewActive;
  }, [previewActive]);

  useEffect(() => {
    if (prevActiveThemeIdRef.current !== appearance.activeThemeId) {
      prevActiveThemeIdRef.current = appearance.activeThemeId;
      if (previewThemeIdRef.current !== null) {
        setPreviewThemeId(null);
        previewActiveRef.current = false;
        onPreviewChangeRef.current(null);
      }
    }
  }, [appearance.activeThemeId]);

  function clearPreview() {
    setPreviewThemeId(null);
    previewActiveRef.current = false;
    onPreviewChangeRef.current(null);
  }

  function handleSubViewChange(next: AppearanceSubView) {
    if (next === subView) return;
    clearPreview();
    if (next !== "studio") {
      setStudioEditThemeId(null);
      setStudioDuplicateFromId(null);
    }
    setSubView(next);
  }

  function handlePreviewTheme(themeId: string | null) {
    setPreviewThemeId(themeId);
    if (themeId) {
      previewActiveRef.current = true;
      onPreviewChange({
        appearance: { ...appearance, activeThemeId: themeId, accentOverride: null },
      });
    } else {
      previewActiveRef.current = false;
      onPreviewChange(null);
    }
  }

  function handlePreviewDraft(draft: CustomThemeRecord | null) {
    if (draft) {
      previewActiveRef.current = true;
      onPreviewChange({
        appearance: { ...appearance, activeThemeId: draft.id, accentOverride: null },
        customTheme: draft,
      });
    } else {
      previewActiveRef.current = false;
      onPreviewChange(null);
    }
  }

  function handleEditCustomTheme(themeId: string) {
    clearPreview();
    setStudioEditThemeId(themeId);
    setStudioDuplicateFromId(null);
    setSubView("studio");
  }

  function handleDuplicateCustomTheme(themeId: string) {
    clearPreview();
    setStudioEditThemeId(null);
    setStudioDuplicateFromId(themeId);
    setSubView("studio");
  }

  async function handleCreateTheme(input: SaveCustomThemeInput): Promise<CustomThemeRecord> {
    const created = await api.createCustomTheme(input);
    await onRefreshThemes();
    return created;
  }

  async function handleUpdateTheme(
    themeId: string,
    input: SaveCustomThemeInput,
  ): Promise<CustomThemeRecord> {
    const updated = await api.updateCustomTheme(themeId, input);
    await onRefreshThemes();
    return updated;
  }

  async function handleDeleteTheme(themeId: string): Promise<void> {
    await api.deleteCustomTheme(themeId);
    await onRefreshThemes();
  }

  async function handleImportThemeFile(
    fileName: string,
    rawJson: string,
  ): Promise<CustomThemeRecord> {
    const imported = await api.importCustomThemeFile(fileName, rawJson);
    await onRefreshThemes();
    return imported;
  }

  async function handleExportThemeFile(themeId: string): Promise<void> {
    const raw = await api.exportCustomThemeFile(themeId);
    const theme = customThemes.find((item) => item.id === themeId);
    const defaultName = theme ? slugifyFileName(theme.name) : "theme.focustheme";
    const savedPath = await api.saveJsonFile(
      defaultName,
      raw,
      "focustheme",
      "Export custom theme",
    );
    if (savedPath) {
      onNotify(`Saved theme to ${savedPath}`);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          label="Appearance views"
          options={SUB_VIEW_OPTIONS}
          value={subView}
          onChange={handleSubViewChange}
        />
      </div>

      {subView === "themes" && (
        <ThemesGalleryView
          appearance={appearance}
          customThemes={customThemes}
          previewThemeId={previewThemeId}
          onSelectTheme={onSelectTheme}
          onPreviewTheme={handlePreviewTheme}
          onUpdateAppearance={onUpdateAppearance}
          onEditCustomTheme={handleEditCustomTheme}
          onDuplicateCustomTheme={handleDuplicateCustomTheme}
          onOpenStudio={() => handleSubViewChange("studio")}
        />
      )}

      {subView === "studio" && (
        <ThemeStudioView
          customThemes={customThemes}
          timerFont={appearance.timerFont}
          previewResetToken={previewResetToken}
          initialEditThemeId={studioEditThemeId}
          initialDuplicateFromId={studioDuplicateFromId}
          onCreateTheme={handleCreateTheme}
          onUpdateTheme={handleUpdateTheme}
          onDeleteTheme={handleDeleteTheme}
          onPreviewDraft={handlePreviewDraft}
          onImportThemeFile={handleImportThemeFile}
          onExportThemeFile={handleExportThemeFile}
          onApplyTheme={(themeId) => onSelectTheme(themeId)}
          onNotify={onNotify}
          onError={onError}
        />
      )}

      {subView === "display" && (
        <DisplaySettingsView
          appearance={appearance}
          desktopPrefs={desktopPrefs}
          busyDesktop={busyDesktop}
          onUpdateAppearance={onUpdateAppearance}
          onUpdateDesktopPref={onUpdateDesktopPref}
        />
      )}
    </div>
  );
}
