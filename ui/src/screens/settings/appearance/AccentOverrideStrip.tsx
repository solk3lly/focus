import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { PASTEL_ACCENT_PRESETS, resolveAccentOverrideHex } from "../../../utils/builtinThemes";
import { parseHexRgb } from "../../../utils/contrast";

interface AccentOverrideStripProps {
  base: "dark" | "light";
  themeAccentHex: string;
  accentOverride: string | null;
  disabled?: boolean;
  onChangeAccentOverride: (next: string | null) => void;
}

const FULL_HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SHORT_HEX_RE = /^#[0-9a-fA-F]{3}$/;
const BARE_HEX_RE = /^[0-9a-fA-F]{6}$/;
const BARE_SHORT_HEX_RE = /^[0-9a-fA-F]{3}$/;
const PICKER_DEBOUNCE_MS = 150;

function expandShortHex(digits: string): string {
  const upper = digits.toUpperCase();
  return `#${upper[0]}${upper[0]}${upper[1]}${upper[1]}${upper[2]}${upper[2]}`;
}

function toColorPickerHex(hex: string): string {
  const rgb = parseHexRgb(hex);
  if (!rgb) return "#df7443";
  return `#${rgb.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

export function AccentOverrideStrip({
  base,
  themeAccentHex,
  accentOverride,
  disabled = false,
  onChangeAccentOverride,
}: AccentOverrideStripProps) {
  const colorPickerId = useId();
  const hexInputId = useId();
  const debounceRef = useRef<number | null>(null);
  const [isEditingHex, setIsEditingHex] = useState(false);

  const resolvedHex = (resolveAccentOverrideHex(accentOverride, base) ?? themeAccentHex).toUpperCase();
  const isCustomHex = accentOverride !== null && FULL_HEX_RE.test(accentOverride.trim());
  const [draftHex, setDraftHex] = useState(resolvedHex);

  useEffect(() => {
    clearPendingDebounce();
  }, [accentOverride, themeAccentHex, base, disabled]);

  useEffect(() => {
    if (!isEditingHex) {
      setDraftHex(resolvedHex);
    }
  }, [resolvedHex, isEditingHex]);

  function clearPendingDebounce() {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }

  useEffect(() => clearPendingDebounce, []);

  function commitImmediate(next: string | null) {
    if (disabled) return;
    clearPendingDebounce();
    onChangeAccentOverride(next);
  }

  function handleColorPickerChange(e: ChangeEvent<HTMLInputElement>) {
    if (disabled) return;
    const normalized = e.target.value.toUpperCase();
    setDraftHex(normalized);
    clearPendingDebounce();
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      onChangeAccentOverride(normalized);
    }, PICKER_DEBOUNCE_MS);
  }

  function handleHexInputChange(e: ChangeEvent<HTMLInputElement>) {
    if (disabled) return;
    clearPendingDebounce();
    const raw = e.target.value;
    setDraftHex(raw);
    const trimmed = raw.trim();
    if (FULL_HEX_RE.test(trimmed)) {
      commitImmediate(trimmed.toUpperCase());
    }
  }

  function finalizeHexDraft() {
    if (disabled) {
      setDraftHex(resolvedHex);
      return;
    }
    const trimmed = draftHex.trim();
    if (FULL_HEX_RE.test(trimmed)) {
      const normalized = trimmed.toUpperCase();
      setDraftHex(normalized);
      if (normalized !== resolvedHex) {
        commitImmediate(normalized);
      }
      return;
    }
    if (BARE_HEX_RE.test(trimmed)) {
      const normalized = `#${trimmed.toUpperCase()}`;
      setDraftHex(normalized);
      if (normalized !== resolvedHex) {
        commitImmediate(normalized);
      }
      return;
    }
    if (SHORT_HEX_RE.test(trimmed)) {
      const normalized = expandShortHex(trimmed.slice(1));
      setDraftHex(normalized);
      if (normalized !== resolvedHex) {
        commitImmediate(normalized);
      }
      return;
    }
    if (BARE_SHORT_HEX_RE.test(trimmed)) {
      const normalized = expandShortHex(trimmed);
      setDraftHex(normalized);
      if (normalized !== resolvedHex) {
        commitImmediate(normalized);
      }
      return;
    }
    setDraftHex(resolvedHex);
  }

  function handleHexKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      finalizeHexDraft();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      clearPendingDebounce();
      setDraftHex(resolvedHex);
      e.currentTarget.blur();
    }
  }

  const colorPickerValue = toColorPickerHex(
    FULL_HEX_RE.test(draftHex.trim()) ? draftHex.trim() : resolvedHex,
  );

  return (
    <div
      className="focus-accent-strip"
      role="group"
      aria-label="Accent color override"
      data-disabled={disabled}
    >
      <button
        type="button"
        className="focus-accent-chip"
        disabled={disabled}
        aria-pressed={accentOverride === null}
        data-swatch-hex={themeAccentHex}
        onClick={() => commitImmediate(null)}
      >
        <span
          className="focus-accent-chip-dot"
          style={{ backgroundColor: themeAccentHex }}
          aria-hidden="true"
        />
        <span>Theme default</span>
      </button>

      {PASTEL_ACCENT_PRESETS.map((preset) => {
        const hex = base === "light" ? preset.lightHex : preset.darkHex;
        return (
          <button
            key={preset.id}
            type="button"
            className="focus-accent-chip"
            disabled={disabled}
            aria-pressed={accentOverride === preset.id}
            data-swatch-hex={hex}
            onClick={() => commitImmediate(preset.id)}
          >
            <span
              className="focus-accent-chip-dot"
              style={{ backgroundColor: hex }}
              aria-hidden="true"
            />
            <span>{preset.label}</span>
          </button>
        );
      })}

      <div className="focus-accent-custom" data-active={isCustomHex} data-disabled={disabled}>
        <label htmlFor={colorPickerId} className="visually-hidden">
          Custom accent color
        </label>
        <input
          id={colorPickerId}
          type="color"
          disabled={disabled}
          className="focus-color-picker-input"
          value={colorPickerValue}
          onChange={handleColorPickerChange}
        />
        <label htmlFor={hexInputId} className="visually-hidden">
          Custom accent hex
        </label>
        <input
          id={hexInputId}
          type="text"
          disabled={disabled}
          className="focus-accent-hex-input"
          value={draftHex}
          maxLength={16}
          placeholder="#RRGGBB"
          spellCheck={false}
          autoComplete="off"
          onFocus={() => setIsEditingHex(true)}
          onBlur={() => {
            setIsEditingHex(false);
            finalizeHexDraft();
          }}
          onChange={handleHexInputChange}
          onKeyDown={handleHexKeyDown}
        />
      </div>
    </div>
  );
}
