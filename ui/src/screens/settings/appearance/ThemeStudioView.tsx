import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { ConfirmButton } from "../../../components/ConfirmButton";
import { Segmented } from "../../../components/Segmented";
import type { CustomThemeRecord, SaveCustomThemeInput, TimerFontId } from "../../../types";
import {
  BUILTIN_THEMES,
  getBuiltinTheme,
  type CoreColorTokenKey,
  type SwatchTokenKey,
} from "../../../utils/builtinThemes";
import { generateMatchingPastelSwatches, parseHexRgb } from "../../../utils/contrast";
import { LiveColorPreviewPanel } from "./LiveColorPreviewPanel";

const CORE_GROUPS: readonly {
  title: string;
  tokens: readonly { key: CoreColorTokenKey; label: string }[];
}[] = [
  {
    title: "Surfaces",
    tokens: [
      { key: "--canvas-bg", label: "Canvas background" },
      { key: "--sidebar-bg", label: "Sidebar background" },
      { key: "--sidebar-active", label: "Sidebar active" },
      { key: "--surface", label: "Card / Surface" },
      { key: "--surface-hover", label: "Surface hover" },
    ],
  },
  {
    title: "Borders",
    tokens: [
      { key: "--border-subtle", label: "Subtle border" },
      { key: "--border-strong", label: "Strong border" },
    ],
  },
  {
    title: "Text",
    tokens: [
      { key: "--text-primary", label: "Primary text" },
      { key: "--text-secondary", label: "Secondary text" },
      { key: "--text-muted", label: "Muted text" },
    ],
  },
  {
    title: "Accent",
    tokens: [{ key: "--accent", label: "Accent color" }],
  },
];

const CORE_KEYS: readonly CoreColorTokenKey[] = CORE_GROUPS.flatMap((g) =>
  g.tokens.map((t) => t.key),
);

const SWATCH_TOKENS: readonly { key: SwatchTokenKey; label: string }[] = [
  { key: "--swatch-1", label: "Swatch 1" },
  { key: "--swatch-2", label: "Swatch 2" },
  { key: "--swatch-3", label: "Swatch 3" },
  { key: "--swatch-4", label: "Swatch 4" },
  { key: "--swatch-5", label: "Swatch 5" },
  { key: "--swatch-6", label: "Swatch 6" },
  { key: "--swatch-7", label: "Swatch 7" },
  { key: "--swatch-8", label: "Swatch 8" },
];

const SWATCH_KEYS: readonly SwatchTokenKey[] = SWATCH_TOKENS.map((t) => t.key);

type TokenSection = "colors" | "swatches";
type ThemeTokenKey = CoreColorTokenKey | SwatchTokenKey;

const BASE_OPTIONS: readonly { id: "dark" | "light"; label: string }[] = [
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
];

const MAX_THEME_FILE_BYTES = 100 * 1024;
const MAX_THEME_NAME_LEN = 64;

interface StudioDraft {
  editingThemeId: string | null;
  starterKey: string;
  name: string;
  author: string;
  base: "dark" | "light";
  colors: Record<CoreColorTokenKey, string>;
  swatches: Record<SwatchTokenKey, string>;
  hexInputs: Record<CoreColorTokenKey | SwatchTokenKey, string>;
}

interface StudioSnapshot {
  name: string;
  author: string;
  base: "dark" | "light";
  colors: Record<CoreColorTokenKey, string>;
  swatches: Record<SwatchTokenKey, string>;
}

function normalizeHex(hex: string): string | null {
  const rgb = parseHexRgb(hex);
  if (!rgb) return null;
  return `#${rgb.map((n) => n.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

function toPickerHex(hex: string): string {
  const normalized = normalizeHex(hex);
  return normalized ? normalized.toLowerCase() : "#df7443";
}

function buildHexInputs(
  colors: Record<CoreColorTokenKey, string>,
  swatches: Record<SwatchTokenKey, string>,
): Record<CoreColorTokenKey | SwatchTokenKey, string> {
  return { ...colors, ...swatches };
}

function resolveTokenMap<K extends string>(
  keys: readonly K[],
  defaults: Record<K, string>,
  source?: Record<string, string>,
): Record<K, string> {
  const out = {} as Record<K, string>;
  for (const key of keys) {
    out[key] = normalizeHex(source?.[key] ?? "") ?? defaults[key].toUpperCase();
  }
  return out;
}

function setTokenValue(
  draft: StudioDraft,
  section: TokenSection,
  key: ThemeTokenKey,
  raw: string,
  normalized: string | null,
): StudioDraft {
  const hexInputs = { ...draft.hexInputs, [key]: raw };
  if (!normalized) {
    return { ...draft, hexInputs };
  }
  if (section === "colors") {
    return {
      ...draft,
      colors: { ...draft.colors, [key]: normalized },
      hexInputs,
    };
  }
  return {
    ...draft,
    swatches: { ...draft.swatches, [key]: normalized },
    hexInputs,
  };
}

interface ColorTokenControlsProps {
  label: string;
  pickerHex: string;
  rawHex: string;
  baselineHex: string;
  disabled: boolean;
  onPick: (value: string) => void;
  onHexChange: (value: string) => void;
  onHexBlur: () => void;
  onReset: () => void;
}

function ColorTokenControls({
  label,
  pickerHex,
  rawHex,
  baselineHex,
  disabled,
  onPick,
  onHexChange,
  onHexBlur,
  onReset,
}: ColorTokenControlsProps) {
  const isInvalid = parseHexRgb(rawHex) === null;
  return (
    <div className="focus-studio-token-controls">
      <input
        type="color"
        aria-label={`${label} picker`}
        className="focus-color-picker-input"
        disabled={disabled}
        value={pickerHex}
        onChange={(e) => onPick(e.target.value)}
      />
      <input
        type="text"
        aria-label={`${label} hex`}
        aria-invalid={isInvalid}
        className="focus-accent-hex-input"
        maxLength={7}
        spellCheck={false}
        autoComplete="off"
        disabled={disabled}
        value={rawHex}
        onChange={(e) => onHexChange(e.target.value)}
        onBlur={onHexBlur}
      />
      <button
        type="button"
        className="focus-btn-quiet focus-studio-reset-btn"
        aria-label={`Reset ${label}`}
        disabled={disabled || rawHex === baselineHex}
        onClick={onReset}
      >
        Reset
      </button>
    </div>
  );
}

function withCopySuffix(name: string): string {
  const trimmed = name.trim() || "Custom Theme";
  const suffix = " Copy";
  if (trimmed.length + suffix.length <= MAX_THEME_NAME_LEN) {
    return `${trimmed}${suffix}`;
  }
  return `${trimmed.slice(0, MAX_THEME_NAME_LEN - suffix.length).trimEnd()}${suffix}`;
}

function draftFromStarter(starterKey: string): { draft: StudioDraft; snapshot: StudioSnapshot } {
  const isBlankLight = starterKey === "blank-light";
  const isBlankDark = starterKey === "blank-dark";
  const builtin = isBlankLight
    ? getBuiltinTheme("light")!
    : isBlankDark
      ? getBuiltinTheme("dark")!
      : (getBuiltinTheme(starterKey) ?? getBuiltinTheme("dark")!);

  const name = isBlankLight
    ? "Untitled Light"
    : isBlankDark
      ? "Untitled Dark"
      : `${builtin.name} Copy`;
  const colors = resolveTokenMap(CORE_KEYS, builtin.colors, builtin.colors);
  const swatches = resolveTokenMap(SWATCH_KEYS, builtin.swatches, builtin.swatches);

  return {
    draft: {
      editingThemeId: null,
      starterKey,
      name,
      author: "",
      base: builtin.base,
      colors,
      swatches,
      hexInputs: buildHexInputs(colors, swatches),
    },
    snapshot: {
      name,
      author: "",
      base: builtin.base,
      colors: { ...colors },
      swatches: { ...swatches },
    },
  };
}

function draftFromCustomTheme(
  theme: CustomThemeRecord,
  mode: "edit" | "duplicate",
): { draft: StudioDraft; snapshot: StudioSnapshot } {
  const base: "dark" | "light" = theme.base === "light" ? "light" : "dark";
  const baseDefaults = getBuiltinTheme(base) ?? getBuiltinTheme("dark")!;
  const colors = resolveTokenMap(CORE_KEYS, baseDefaults.colors, theme.colors);
  const swatches = resolveTokenMap(SWATCH_KEYS, baseDefaults.swatches, theme.swatches);
  const name = mode === "duplicate" ? withCopySuffix(theme.name) : theme.name;
  const author = theme.author ?? "";

  return {
    draft: {
      editingThemeId: mode === "edit" ? theme.id : null,
      starterKey: base === "light" ? "blank-light" : "blank-dark",
      name,
      author,
      base,
      colors,
      swatches,
      hexInputs: buildHexInputs(colors, swatches),
    },
    snapshot: {
      name,
      author,
      base,
      colors: { ...colors },
      swatches: { ...swatches },
    },
  };
}

function draftToCustomRecord(draft: StudioDraft): CustomThemeRecord {
  const now = new Date().toISOString();
  return {
    id: draft.editingThemeId ?? "__studio_draft__",
    name: draft.name.trim() || "Draft theme",
    author: draft.author.trim() || null,
    base: draft.base,
    colors: { ...draft.colors },
    swatches: { ...draft.swatches },
    createdAt: now,
    updatedAt: now,
  };
}

export interface ThemeStudioViewProps {
  customThemes: CustomThemeRecord[];
  activeThemeId: string;
  timerFont?: TimerFontId;
  initialEditThemeId?: string | null;
  initialDuplicateFromId?: string | null;
  busy?: boolean;
  onCreateTheme: (input: SaveCustomThemeInput) => Promise<CustomThemeRecord>;
  onUpdateTheme: (themeId: string, input: SaveCustomThemeInput) => Promise<CustomThemeRecord>;
  onDeleteTheme: (themeId: string) => Promise<void>;
  onPreviewDraft: (draft: CustomThemeRecord | null) => void;
  onImportThemeFile?: (fileName: string, rawJson: string) => Promise<CustomThemeRecord | null>;
  onExportThemeFile?: (themeId: string) => Promise<void>;
  onApplyTheme?: (themeId: string) => void;
  onNotify?: (message: string) => void;
  onError?: (message: string) => void;
}

export function ThemeStudioView({
  customThemes,
  timerFont,
  initialEditThemeId = null,
  initialDuplicateFromId = null,
  busy = false,
  onCreateTheme,
  onUpdateTheme,
  onDeleteTheme,
  onPreviewDraft,
  onImportThemeFile,
  onExportThemeFile,
  onApplyTheme,
  onNotify,
  onError,
}: ThemeStudioViewProps) {
  const initialJump = (() => {
    if (initialEditThemeId) {
      const target = customThemes.find((t) => t.id === initialEditThemeId);
      if (target) {
        return {
          ...draftFromCustomTheme(target, "edit"),
          matchedJumpKey: `edit:${initialEditThemeId}`,
        };
      }
    }
    if (initialDuplicateFromId) {
      const customTarget = customThemes.find((t) => t.id === initialDuplicateFromId);
      if (customTarget) {
        return {
          ...draftFromCustomTheme(customTarget, "duplicate"),
          matchedJumpKey: `dup:${initialDuplicateFromId}`,
        };
      }
      const builtinTarget = getBuiltinTheme(initialDuplicateFromId);
      if (builtinTarget) {
        return {
          ...draftFromStarter(builtinTarget.id),
          matchedJumpKey: `dup:${initialDuplicateFromId}`,
        };
      }
    }
    return { ...draftFromStarter("dark"), matchedJumpKey: null };
  })();

  const [draft, setDraft] = useState<StudioDraft>(initialJump.draft);
  const [baseline, setBaseline] = useState<StudioSnapshot>(initialJump.snapshot);
  const [previewWholeApp, setPreviewWholeApp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const savedSelectId = useId();
  const starterSelectId = useId();
  const nameInputId = useId();
  const authorInputId = useId();
  const importInputRef = useRef<HTMLInputElement>(null);

  const lastAppliedJumpRef = useRef<string | null>(initialJump.matchedJumpKey);
  const previewWholeAppRef = useRef(previewWholeApp);
  previewWholeAppRef.current = previewWholeApp;
  const onPreviewDraftRef = useRef(onPreviewDraft);
  onPreviewDraftRef.current = onPreviewDraft;

  useEffect(() => {
    return () => {
      if (previewWholeAppRef.current) {
        onPreviewDraftRef.current(null);
      }
    };
  }, []);

  useEffect(() => {
    if (!previewWholeApp) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        setPreviewWholeApp(false);
        previewWholeAppRef.current = false;
        onPreviewDraftRef.current(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [previewWholeApp]);

  useEffect(() => {
    const jumpKey = initialEditThemeId
      ? `edit:${initialEditThemeId}`
      : initialDuplicateFromId
        ? `dup:${initialDuplicateFromId}`
        : null;
    if (!jumpKey) {
      lastAppliedJumpRef.current = null;
      return;
    }
    if (jumpKey === lastAppliedJumpRef.current) return;

    if (initialEditThemeId) {
      const target = customThemes.find((t) => t.id === initialEditThemeId);
      if (target) {
        const next = draftFromCustomTheme(target, "edit");
        lastAppliedJumpRef.current = jumpKey;
        setDraft(next.draft);
        setBaseline(next.snapshot);
        setValidationError(null);
        if (previewWholeAppRef.current) {
          onPreviewDraftRef.current(draftToCustomRecord(next.draft));
        }
      }
      return;
    }

    if (initialDuplicateFromId) {
      const customTarget = customThemes.find((t) => t.id === initialDuplicateFromId);
      const builtinTarget = getBuiltinTheme(initialDuplicateFromId);
      const next = customTarget
        ? draftFromCustomTheme(customTarget, "duplicate")
        : builtinTarget
          ? draftFromStarter(builtinTarget.id)
          : null;
      if (next) {
        lastAppliedJumpRef.current = jumpKey;
        setDraft(next.draft);
        setBaseline(next.snapshot);
        setValidationError(null);
        if (previewWholeAppRef.current) {
          onPreviewDraftRef.current(draftToCustomRecord(next.draft));
        }
      }
    }
  }, [initialEditThemeId, initialDuplicateFromId, customThemes]);

  const controlsDisabled = busy || saving;

  function emitDraftIfPreviewing(nextDraft: StudioDraft, activePreview = previewWholeApp) {
    if (activePreview) {
      onPreviewDraft(draftToCustomRecord(nextDraft));
    }
  }

  function clearPreview() {
    setPreviewWholeApp(false);
    previewWholeAppRef.current = false;
    onPreviewDraft(null);
  }

  function applyLoadedState(loaded: { draft: StudioDraft; snapshot: StudioSnapshot }) {
    setDraft(loaded.draft);
    setBaseline(loaded.snapshot);
    setValidationError(null);
    emitDraftIfPreviewing(loaded.draft);
  }

  function handleSelectSavedTheme(themeId: string) {
    if (!themeId) {
      applyLoadedState(draftFromStarter(draft.starterKey));
      return;
    }
    const target = customThemes.find((t) => t.id === themeId);
    if (!target) return;
    applyLoadedState(draftFromCustomTheme(target, "edit"));
  }

  function handleSelectStarter(starterKey: string) {
    applyLoadedState(draftFromStarter(starterKey));
  }

  function handleDuplicateCurrent() {
    const colors = { ...draft.colors };
    const swatches = { ...draft.swatches };
    const copyName = withCopySuffix(draft.name);
    const nextDraft: StudioDraft = {
      ...draft,
      editingThemeId: null,
      name: copyName,
      colors,
      swatches,
      hexInputs: buildHexInputs(colors, swatches),
    };
    applyLoadedState({
      draft: nextDraft,
      snapshot: {
        name: copyName,
        author: draft.author,
        base: draft.base,
        colors: { ...colors },
        swatches: { ...swatches },
      },
    });
  }

  function handleBaseChange(nextBase: "dark" | "light") {
    const nextDraft: StudioDraft = { ...draft, base: nextBase };
    setDraft(nextDraft);
    emitDraftIfPreviewing(nextDraft);
  }

  function handleTokenPicker(section: TokenSection, key: ThemeTokenKey, value: string) {
    const normalized = value.toUpperCase();
    const nextDraft = setTokenValue(draft, section, key, normalized, normalized);
    setDraft(nextDraft);
    setValidationError(null);
    emitDraftIfPreviewing(nextDraft);
  }

  function handleTokenHexInput(section: TokenSection, key: ThemeTokenKey, raw: string) {
    const normalized = normalizeHex(raw);
    const nextDraft = setTokenValue(draft, section, key, raw, normalized);
    setDraft(nextDraft);
    setValidationError(null);
    if (normalized) {
      emitDraftIfPreviewing(nextDraft);
    }
  }

  function handleTokenHexBlur(key: ThemeTokenKey) {
    const normalized = normalizeHex(draft.hexInputs[key]);
    if (normalized && normalized !== draft.hexInputs[key]) {
      setDraft((prev) => ({
        ...prev,
        hexInputs: { ...prev.hexInputs, [key]: normalized },
      }));
    }
  }

  function handleResetToken(section: TokenSection, key: ThemeTokenKey) {
    const resetValue =
      section === "colors"
        ? baseline.colors[key as CoreColorTokenKey]
        : baseline.swatches[key as SwatchTokenKey];
    const nextDraft = setTokenValue(draft, section, key, resetValue, resetValue);
    setDraft(nextDraft);
    setValidationError(null);
    emitDraftIfPreviewing(nextDraft);
  }

  function handleGenerateMatchingPastels() {
    const baseDefaults = getBuiltinTheme(draft.base) ?? getBuiltinTheme("dark")!;
    const generated = generateMatchingPastelSwatches(draft.colors["--accent"], draft.base);
    const nextSwatches = resolveTokenMap(SWATCH_KEYS, baseDefaults.swatches, generated);
    const nextDraft: StudioDraft = {
      ...draft,
      swatches: nextSwatches,
      hexInputs: { ...draft.hexInputs, ...nextSwatches },
    };
    setDraft(nextDraft);
    setValidationError(null);
    emitDraftIfPreviewing(nextDraft);
  }

  function handleToggleWholeAppPreview(checked: boolean) {
    setPreviewWholeApp(checked);
    previewWholeAppRef.current = checked;
    onPreviewDraft(checked ? draftToCustomRecord(draft) : null);
  }

  function handleCancelEdits() {
    const restoredColors = { ...baseline.colors };
    const restoredSwatches = { ...baseline.swatches };
    setDraft((prev) => ({
      ...prev,
      name: baseline.name,
      author: baseline.author,
      base: baseline.base,
      colors: restoredColors,
      swatches: restoredSwatches,
      hexInputs: buildHexInputs(restoredColors, restoredSwatches),
    }));
    setValidationError(null);
    clearPreview();
  }

  function buildValidatedPayload(forceCopyName: boolean): SaveCustomThemeInput | null {
    const rawName = draft.name.trim();
    if (!rawName) {
      setValidationError("Enter a theme name before saving.");
      return null;
    }
    if (rawName.length > MAX_THEME_NAME_LEN) {
      setValidationError(`Theme name must be ${MAX_THEME_NAME_LEN} characters or fewer.`);
      return null;
    }

    const normalizedColors = {} as Record<CoreColorTokenKey, string>;
    for (const { key, label } of CORE_GROUPS.flatMap((g) => g.tokens)) {
      const normalized = normalizeHex(draft.hexInputs[key]);
      if (!normalized) {
        setValidationError(`"${label}" must be a valid #RGB or #RRGGBB hex color.`);
        return null;
      }
      normalizedColors[key] = normalized;
    }

    const normalizedSwatches = {} as Record<SwatchTokenKey, string>;
    for (const { key, label } of SWATCH_TOKENS) {
      const normalized = normalizeHex(draft.hexInputs[key]);
      if (!normalized) {
        setValidationError(`"${label}" must be a valid #RGB or #RRGGBB hex color.`);
        return null;
      }
      normalizedSwatches[key] = normalized;
    }

    const finalName =
      forceCopyName && draft.editingThemeId && rawName === baseline.name.trim()
        ? withCopySuffix(rawName)
        : rawName;

    return {
      name: finalName,
      author: draft.author.trim() || null,
      base: draft.base,
      colors: normalizedColors,
      swatches: normalizedSwatches,
    };
  }

  async function handleSave(saveAsCopy: boolean) {
    const payload = buildValidatedPayload(saveAsCopy);
    if (!payload) return;

    try {
      setSaving(true);
      setValidationError(null);
      const saved =
        saveAsCopy || !draft.editingThemeId
          ? await onCreateTheme(payload)
          : await onUpdateTheme(draft.editingThemeId, payload);

      const loaded = draftFromCustomTheme(saved, "edit");
      setDraft(loaded.draft);
      setBaseline(loaded.snapshot);
      clearPreview();
      onApplyTheme?.(saved.id);
      onNotify?.(
        saveAsCopy || !draft.editingThemeId
          ? `Saved theme "${saved.name}".`
          : `Updated theme "${saved.name}".`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setValidationError(msg);
      onError?.(msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!draft.editingThemeId) return;
    const deletedName = draft.name.trim() || "custom theme";
    try {
      setSaving(true);
      setValidationError(null);
      await onDeleteTheme(draft.editingThemeId);
      clearPreview();
      const next = draftFromStarter("dark");
      setDraft(next.draft);
      setBaseline(next.snapshot);
      onNotify?.(`Deleted theme "${deletedName}".`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setValidationError(msg);
      onError?.(msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleImportChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !onImportThemeFile) return;
    if (file.size > MAX_THEME_FILE_BYTES) {
      const msg = "Theme file exceeds 100 KB limit.";
      setValidationError(msg);
      onError?.(msg);
      if (importInputRef.current) importInputRef.current.value = "";
      return;
    }
    try {
      setSaving(true);
      setValidationError(null);
      const raw = await file.text();
      const imported = await onImportThemeFile(file.name, raw);
      if (imported) {
        const loaded = draftFromCustomTheme(imported, "edit");
        applyLoadedState(loaded);
        onNotify?.(`Imported theme "${imported.name}".`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setValidationError(msg);
      onError?.(msg);
    } finally {
      setSaving(false);
      if (importInputRef.current) importInputRef.current.value = "";
    }
  }

  async function handleExport() {
    if (!draft.editingThemeId || !onExportThemeFile) return;
    try {
      setSaving(true);
      await onExportThemeFile(draft.editingThemeId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setValidationError(msg);
      onError?.(msg);
    } finally {
      setSaving(false);
    }
  }

  const previewColors = CORE_KEYS.reduce(
    (acc, key) => {
      acc[key] = draft.hexInputs[key];
      return acc;
    },
    {} as Record<CoreColorTokenKey, string>,
  );

  const previewSwatches = SWATCH_TOKENS.reduce(
    (acc, { key }) => {
      acc[key] = draft.hexInputs[key];
      return acc;
    },
    {} as Record<SwatchTokenKey, string>,
  );

  const classicThemes = BUILTIN_THEMES.filter((t) => t.group === "classic");
  const pastelThemes = BUILTIN_THEMES.filter((t) => t.group === "pastel");

  return (
    <div className="focus-studio-layout">
      {/* LEFT COLUMN: CONTROLS */}
      <div className="focus-studio-editor">
        {/* Start / Manage Bar */}
        <section className="focus-studio-section" aria-label="Manage themes">
          <h2 className="focus-settings-heading">Start or edit a theme</h2>
          <div className="focus-studio-manage-grid">
            <div>
              <label htmlFor={savedSelectId} className="block section-lbl mb-1">
                Saved custom theme
              </label>
              <select
                id={savedSelectId}
                className="focus-input"
                disabled={controlsDisabled}
                value={draft.editingThemeId ?? ""}
                onChange={(e) => handleSelectSavedTheme(e.target.value)}
              >
                <option value="">New unsaved theme</option>
                {customThemes.map((theme) => (
                  <option key={theme.id} value={theme.id}>
                    {theme.name} ({theme.base === "light" ? "Light" : "Dark"})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={starterSelectId} className="block section-lbl mb-1">
                Starter template
              </label>
              <select
                id={starterSelectId}
                className="focus-input"
                disabled={controlsDisabled}
                value={draft.editingThemeId ? "" : draft.starterKey}
                onChange={(e) => {
                  if (e.target.value) handleSelectStarter(e.target.value);
                }}
              >
                {draft.editingThemeId && <option value="">Choose starter...</option>}
                <optgroup label="Blank">
                  <option value="blank-dark">Blank Dark</option>
                  <option value="blank-light">Blank Light</option>
                </optgroup>
                <optgroup label="Classic">
                  {classicThemes.map((theme) => (
                    <option key={theme.id} value={theme.id}>
                      {theme.name} ({theme.base === "light" ? "Light" : "Dark"})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Pastel">
                  {pastelThemes.map((theme) => (
                    <option key={theme.id} value={theme.id}>
                      {theme.name} ({theme.base === "light" ? "Light" : "Dark"})
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
          </div>

          <div className="focus-studio-manage-actions">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="focus-btn"
                disabled={controlsDisabled}
                onClick={() => handleSelectStarter(draft.starterKey)}
              >
                + New theme
              </button>
              <button
                type="button"
                className="focus-btn"
                disabled={controlsDisabled}
                onClick={handleDuplicateCurrent}
              >
                Duplicate
              </button>
              <ConfirmButton
                label="Delete"
                confirmLabel="Confirm delete"
                disabled={!draft.editingThemeId || controlsDisabled}
                onConfirm={() => void handleDelete()}
              />
            </div>

            {(onImportThemeFile || onExportThemeFile) && (
              <div className="focus-studio-share-actions">
                {onImportThemeFile && (
                  <>
                    <input
                      ref={importInputRef}
                      data-testid="import-theme-input"
                      type="file"
                      accept=".focustheme,.json,application/json"
                      className="hidden"
                      onChange={(e) => void handleImportChange(e)}
                    />
                    <button
                      type="button"
                      className="focus-btn-quiet"
                      disabled={controlsDisabled}
                      onClick={() => importInputRef.current?.click()}
                    >
                      Import
                    </button>
                  </>
                )}
                {onExportThemeFile && (
                  <button
                    type="button"
                    className="focus-btn-quiet"
                    disabled={!draft.editingThemeId || controlsDisabled}
                    onClick={() => void handleExport()}
                  >
                    Export
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Identity */}
        <section className="focus-settings-divider focus-studio-section" aria-label="Theme identity">
          <h3 className="focus-settings-heading">Identity</h3>
          <div className="focus-studio-identity-grid">
            <div>
              <label htmlFor={nameInputId} className="block section-lbl mb-1">
                Theme name
              </label>
              <input
                id={nameInputId}
                type="text"
                autoComplete="off"
                className="focus-input"
                maxLength={MAX_THEME_NAME_LEN}
                placeholder="e.g. Matcha Notes"
                disabled={controlsDisabled}
                value={draft.name}
                onChange={(e) => {
                  const nextDraft = { ...draft, name: e.target.value };
                  setDraft(nextDraft);
                  setValidationError(null);
                  emitDraftIfPreviewing(nextDraft);
                }}
              />
            </div>

            <div>
              <label htmlFor={authorInputId} className="block section-lbl mb-1">
                Author (optional)
              </label>
              <input
                id={authorInputId}
                type="text"
                autoComplete="off"
                className="focus-input"
                maxLength={64}
                placeholder="Your name"
                disabled={controlsDisabled}
                value={draft.author}
                onChange={(e) => {
                  const nextDraft = { ...draft, author: e.target.value };
                  setDraft(nextDraft);
                  emitDraftIfPreviewing(nextDraft);
                }}
              />
            </div>
          </div>

          <div className="mt-3">
            <span className="block section-lbl mb-1">Base polarity</span>
            <Segmented
              label="Base polarity"
              options={BASE_OPTIONS}
              value={draft.base}
              onChange={handleBaseChange}
            />
          </div>
        </section>

        {/* Core Colors */}
        <section className="focus-settings-divider focus-studio-section" aria-label="Core colors">
          <h3 className="focus-settings-heading">Core colors</h3>
          <div className="focus-studio-groups">
            {CORE_GROUPS.map((group) => (
              <div key={group.title} className="focus-studio-token-group">
                <h4 className="focus-studio-group-label">{group.title}</h4>
                <div className="focus-studio-token-list">
                  {group.tokens.map(({ key, label }) => (
                    <div key={key} className="focus-studio-token-row">
                      <div className="focus-studio-token-meta">
                        <span className="focus-studio-token-label">{label}</span>
                        <code className="focus-studio-token-key">{key}</code>
                      </div>
                      <ColorTokenControls
                        label={label}
                        pickerHex={toPickerHex(draft.colors[key])}
                        rawHex={draft.hexInputs[key]}
                        baselineHex={baseline.colors[key]}
                        disabled={controlsDisabled}
                        onPick={(value) => handleTokenPicker("colors", key, value)}
                        onHexChange={(value) => handleTokenHexInput("colors", key, value)}
                        onHexBlur={() => handleTokenHexBlur(key)}
                        onReset={() => handleResetToken("colors", key)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Harmonious Palette (8 Swatches) */}
        <section
          className="focus-settings-divider focus-studio-section"
          aria-label="Harmonious palette"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h3 className="focus-settings-heading !mb-0">Harmonious palette (8 swatches)</h3>
            <button
              type="button"
              className="focus-btn"
              disabled={controlsDisabled}
              onClick={handleGenerateMatchingPastels}
            >
              Generate matching pastels
            </button>
          </div>
          <div className="focus-studio-swatch-grid">
            {SWATCH_TOKENS.map(({ key, label }) => (
              <div key={key} className="focus-studio-swatch-item">
                <span className="focus-studio-token-label">{label}</span>
                <ColorTokenControls
                  label={label}
                  pickerHex={toPickerHex(draft.swatches[key])}
                  rawHex={draft.hexInputs[key]}
                  baselineHex={baseline.swatches[key]}
                  disabled={controlsDisabled}
                  onPick={(value) => handleTokenPicker("swatches", key, value)}
                  onHexChange={(value) => handleTokenHexInput("swatches", key, value)}
                  onHexBlur={() => handleTokenHexBlur(key)}
                  onReset={() => handleResetToken("swatches", key)}
                />
              </div>
            ))}
          </div>
        </section>

        {/* Actions */}
        <section className="focus-settings-divider focus-studio-actions-bar" aria-label="Save actions">
          {validationError && (
            <p className="focus-studio-error" role="alert">
              {validationError}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="focus-btn focus-btn-primary"
              disabled={controlsDisabled}
              onClick={() => void handleSave(false)}
            >
              {saving ? "Saving..." : "Save theme"}
            </button>
            <button
              type="button"
              className="focus-btn"
              disabled={controlsDisabled}
              onClick={() => void handleSave(true)}
            >
              Save as copy
            </button>
            <button
              type="button"
              className="focus-btn-quiet"
              disabled={controlsDisabled}
              onClick={handleCancelEdits}
            >
              Cancel / Reset edits
            </button>
          </div>
        </section>
      </div>

      {/* RIGHT COLUMN: PINNED LIVE COLOR PREVIEW PANEL */}
      <div className="focus-studio-preview-col">
        <LiveColorPreviewPanel
          name={draft.name}
          base={draft.base}
          colors={previewColors}
          swatches={previewSwatches}
          fallbackColors={draft.colors}
          fallbackSwatches={draft.swatches}
          timerFont={timerFont}
        />

        <label className="focus-studio-preview-toggle">
          <input
            type="checkbox"
            checked={previewWholeApp}
            disabled={controlsDisabled}
            onChange={(e) => handleToggleWholeAppPreview(e.target.checked)}
          />
          <span>Preview across whole app</span>
        </label>
      </div>
    </div>
  );
}
