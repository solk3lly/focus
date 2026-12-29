import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { CustomThemeRecord, SaveCustomThemeInput } from "../../../types";
import { getBuiltinTheme } from "../../../utils/builtinThemes";
import { LiveColorPreviewPanel } from "./LiveColorPreviewPanel";
import { ThemeStudioView } from "./ThemeStudioView";

const SAVED_CUSTOM_THEME: CustomThemeRecord = {
  id: "custom:midnight-tea.focustheme",
  name: "Midnight Tea",
  author: "Alex",
  base: "dark",
  colors: {
    "--canvas-bg": "#14181A",
    "--sidebar-bg": "#1A2023",
    "--sidebar-active": "#283236",
    "--surface": "#1F262A",
    "--surface-hover": "#262F34",
    "--border-subtle": "#2E393F",
    "--border-strong": "#42525B",
    "--text-primary": "#EAEFF2",
    "--text-secondary": "#B6C4CC",
    "--text-muted": "#90A1AB",
    "--accent": "#8CCBC2",
  },
  swatches: {
    "--swatch-1": "#86B3E6",
    "--swatch-2": "#7CC7BD",
    "--swatch-3": "#B3A1E3",
    "--swatch-4": "#E3A38E",
    "--swatch-5": "#8EC7A0",
    "--swatch-6": "#DE99B4",
    "--swatch-7": "#DBC182",
    "--swatch-8": "#9EB3C2",
  },
  createdAt: "2026-12-28T00:00:00Z",
  updatedAt: "2026-12-28T00:00:00Z",
};

function makeCreatedRecord(input: SaveCustomThemeInput, id = "custom:new-1.focustheme"): CustomThemeRecord {
  return {
    id,
    name: input.name,
    author: input.author ?? null,
    base: input.base,
    colors: { ...input.colors },
    swatches: { ...input.swatches },
    createdAt: "2026-12-29T00:00:00Z",
    updatedAt: "2026-12-29T00:00:00Z",
  };
}

describe("LiveColorPreviewPanel", () => {
  it("validates hex inputs before computing WCAG contrast so partial hex never shows 21:1 AAA", () => {
    const matcha = getBuiltinTheme("matcha-cream")!;
    render(
      <LiveColorPreviewPanel
        name="Draft"
        base="light"
        colors={{ ...matcha.colors, "--accent": "#5B" }}
        swatches={{ ...matcha.swatches }}
      />,
    );

    const accentBtnCheck = screen.getByTestId("contrast-accent-ink");
    const accentCanvasCheck = screen.getByTestId("contrast-accent-canvas");
    expect(accentBtnCheck).toHaveAttribute("data-grade", "Invalid");
    expect(accentCanvasCheck).toHaveAttribute("data-grade", "Invalid");
    expect(accentCanvasCheck).not.toHaveTextContent(/21(?:\.0)?:1/);
    expect(accentCanvasCheck).not.toHaveTextContent(/AAA/);
  });

  it("renders preview elements and accurate contrast pills for readable and low-contrast combos", () => {
    const peach = getBuiltinTheme("peach-milk")!;
    const { rerender } = render(
      <LiveColorPreviewPanel
        name="Peach Draft"
        base="light"
        colors={{ ...peach.colors }}
        swatches={{ ...peach.swatches }}
        timerFont="ibm-plex-mono"
      />,
    );

    const panel = screen.getByLabelText(/live color preview/i);
    expect(within(panel).getByText("25:00")).toBeInTheDocument();
    expect(within(panel).getByText("Start focus")).toBeInTheDocument();
    expect(within(panel).getByText("Pause")).toBeInTheDocument();
    expect(panel.querySelectorAll("[data-preview-heat]")).toHaveLength(5);
    expect(panel.querySelectorAll("[data-preview-swatch]")).toHaveLength(8);
    expect(screen.getByTestId("contrast-primary-text")).toHaveAttribute("data-grade", "AAA");
    expect(screen.getByTestId("contrast-accent-canvas")).toHaveAttribute("data-grade", "AA");

    // Pale accent on pale canvas triggers Low contrast without crashing
    rerender(
      <LiveColorPreviewPanel
        name="Pale Draft"
        base="light"
        colors={{ ...peach.colors, "--accent": "#F7E8EC" }}
        swatches={{ ...peach.swatches }}
      />,
    );

    expect(screen.getByTestId("contrast-accent-canvas")).toHaveAttribute("data-grade", "Low");
    expect(screen.getByTestId("contrast-accent-ink")).toHaveAttribute("data-grade", "AAA");
  });
});

describe("ThemeStudioView", () => {
  it("creates a new theme from Matcha Cream, normalizes hex, saves, and applies it", async () => {
    const user = userEvent.setup();
    const matcha = getBuiltinTheme("matcha-cream")!;
    const onCreateTheme = vi.fn(async (input: SaveCustomThemeInput) => makeCreatedRecord(input));
    const onApplyTheme = vi.fn();

    render(
      <ThemeStudioView
        customThemes={[SAVED_CUSTOM_THEME]}
        onCreateTheme={onCreateTheme}
        onUpdateTheme={vi.fn()}
        onDeleteTheme={vi.fn()}
        onPreviewDraft={vi.fn()}
        onApplyTheme={onApplyTheme}
      />,
    );

    // Choose Matcha Cream starter
    const starterSelect = screen.getByLabelText(/starter template/i);
    await user.selectOptions(starterSelect, "matcha-cream");

    // Rename to "My Sage"
    const nameInput = screen.getByLabelText(/theme name/i);
    await user.clear(nameInput);
    await user.type(nameInput, "My Sage");

    // Change --accent via hex text input with surrounding whitespace (verifies paste/trim & normalization)
    const accentHex = screen.getByRole("textbox", { name: /accent color hex/i });
    await user.clear(accentHex);
    await user.type(accentHex, "  #5b8a72  ");

    // Live preview reflects #5B8A72 immediately
    const previewPanel = screen.getByLabelText(/live color preview/i);
    expect(previewPanel.style.getPropertyValue("--preview-accent").toUpperCase()).toBe("#5B8A72");

    await user.click(screen.getByRole("button", { name: /^save theme$/i }));

    await waitFor(() => {
      expect(onCreateTheme).toHaveBeenCalledTimes(1);
    });
    expect(onCreateTheme).toHaveBeenCalledWith({
      name: "My Sage",
      author: null,
      base: "light",
      colors: {
        ...matcha.colors,
        "--accent": "#5B8A72",
      },
      swatches: { ...matcha.swatches },
    });
    expect(onApplyTheme).toHaveBeenCalledWith("custom:new-1.focustheme");
  });

  it("updates Live Color Preview Panel and WCAG contrast pills while editing --accent and --canvas-bg, and resets individual tokens", async () => {
    const user = userEvent.setup();
    render(
      <ThemeStudioView
        customThemes={[]}
        onCreateTheme={vi.fn()}
        onUpdateTheme={vi.fn()}
        onDeleteTheme={vi.fn()}
        onPreviewDraft={vi.fn()}
      />,
    );

    const starterSelect = screen.getByLabelText(/starter template/i);
    await user.selectOptions(starterSelect, "matcha-cream");

    const accentHex = screen.getByRole("textbox", { name: /accent color hex/i });
    const canvasHex = screen.getByRole("textbox", { name: /canvas background hex/i });

    // Set unreadable accent on light canvas -> Low without blocking editing
    await user.clear(accentHex);
    await user.type(accentHex, "#F0F4F1");
    expect(screen.getByTestId("contrast-accent-canvas")).toHaveAttribute("data-grade", "Low");

    // Half-typed hex shows Invalid rather than 21:1 AAA
    await user.clear(canvasHex);
    await user.type(canvasHex, "#F4");
    expect(screen.getByTestId("contrast-primary-text")).toHaveAttribute("data-grade", "Invalid");
    expect(screen.getByTestId("contrast-primary-text")).not.toHaveTextContent(/AAA/);

    // Resetting canvas background restores Matcha Cream's #F4F8F5
    await user.click(screen.getByRole("button", { name: /reset canvas background/i }));
    expect(canvasHex).toHaveValue("#F4F8F5");
    expect(screen.getByTestId("contrast-primary-text")).toHaveAttribute("data-grade", "AAA");

    // Native color picker updates accent without snapping back (#3355AA on #F4F8F5 is ~6.7:1 -> AA)
    const accentPicker = screen.getByLabelText(/accent color picker/i);
    fireEvent.input(accentPicker, { target: { value: "#3355aa" } });
    expect(accentPicker).toHaveValue("#3355aa");
    expect(accentHex).toHaveValue("#3355AA");
    expect(screen.getByTestId("contrast-accent-canvas")).toHaveAttribute("data-grade", "AA");
  });

  it("generates 8 distinct valid matching pastel swatch colors", async () => {
    const user = userEvent.setup();
    render(
      <ThemeStudioView
        customThemes={[]}
        onCreateTheme={vi.fn()}
        onUpdateTheme={vi.fn()}
        onDeleteTheme={vi.fn()}
        onPreviewDraft={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: /generate matching pastels/i }));

    const values: string[] = [];
    for (let i = 1; i <= 8; i++) {
      const input = screen.getByRole("textbox", { name: new RegExp(`swatch ${i} hex`, "i") });
      const val = (input as HTMLInputElement).value;
      expect(val).toMatch(/^#[0-9A-F]{6}$/);
      values.push(val);
    }
    expect(new Set(values).size).toBe(8);
  });

  it("supports whole-app draft preview and guarantees cleanup on cancel, toggle off, and unmount", async () => {
    const user = userEvent.setup();
    const onPreviewDraft = vi.fn<(draft: CustomThemeRecord | null) => void>();

    const { unmount } = render(
      <ThemeStudioView
        customThemes={[SAVED_CUSTOM_THEME]}
        onCreateTheme={vi.fn()}
        onUpdateTheme={vi.fn()}
        onDeleteTheme={vi.fn()}
        onPreviewDraft={onPreviewDraft}
      />,
    );

    const previewToggle = screen.getByRole("checkbox", { name: /preview across whole app/i });
    expect(previewToggle).not.toBeChecked();

    // Toggle ON emits draft
    await user.click(previewToggle);
    expect(onPreviewDraft).toHaveBeenCalled();
    const firstDraft = onPreviewDraft.mock.calls.at(-1)?.[0];
    expect(firstDraft).not.toBeNull();

    // Editing updates whole-app draft
    const accentHex = screen.getByRole("textbox", { name: /accent color hex/i });
    await user.clear(accentHex);
    await user.type(accentHex, "#7EA6E0");
    expect(onPreviewDraft.mock.calls.at(-1)?.[0]?.colors["--accent"]).toBe("#7EA6E0");

    // Toggle OFF emits null
    await user.click(previewToggle);
    expect(onPreviewDraft).toHaveBeenLastCalledWith(null);

    // Cancel / Reset edits clears preview and resets edits
    await user.click(previewToggle);
    expect(onPreviewDraft.mock.calls.at(-1)?.[0]).not.toBeNull();
    await user.click(screen.getByRole("button", { name: /cancel \/ reset edits/i }));
    expect(onPreviewDraft).toHaveBeenLastCalledWith(null);
    expect(previewToggle).not.toBeChecked();

    // Unmount while previewing emits null
    await user.click(previewToggle);
    expect(onPreviewDraft.mock.calls.at(-1)?.[0]).not.toBeNull();
    unmount();
    expect(onPreviewDraft).toHaveBeenLastCalledWith(null);
  });

  it("edits an existing saved custom theme and updates it via onUpdateTheme", async () => {
    const user = userEvent.setup();
    const onUpdateTheme = vi.fn(async (id: string, input: SaveCustomThemeInput) => ({
      ...SAVED_CUSTOM_THEME,
      ...input,
      id,
      author: input.author ?? null,
    }));

    render(
      <ThemeStudioView
        customThemes={[SAVED_CUSTOM_THEME]}
        onCreateTheme={vi.fn()}
        onUpdateTheme={onUpdateTheme}
        onDeleteTheme={vi.fn()}
        onPreviewDraft={vi.fn()}
      />,
    );

    const savedSelect = screen.getByLabelText(/saved custom theme/i);
    await user.selectOptions(savedSelect, SAVED_CUSTOM_THEME.id);

    const nameInput = screen.getByLabelText(/theme name/i);
    expect(nameInput).toHaveValue("Midnight Tea");
    await user.clear(nameInput);
    await user.type(nameInput, "Midnight Matcha");

    await user.click(screen.getByRole("button", { name: /^save theme$/i }));

    await waitFor(() => {
      expect(onUpdateTheme).toHaveBeenCalledWith(SAVED_CUSTOM_THEME.id, {
        name: "Midnight Matcha",
        author: "Alex",
        base: "dark",
        colors: { ...SAVED_CUSTOM_THEME.colors },
        swatches: { ...SAVED_CUSTOM_THEME.swatches },
      });
    });
  });

  it("requires two-click confirmation before deleting a saved custom theme", async () => {
    const user = userEvent.setup();
    const onDeleteTheme = vi.fn(async () => {});

    render(
      <ThemeStudioView
        customThemes={[SAVED_CUSTOM_THEME]}
        initialEditThemeId={SAVED_CUSTOM_THEME.id}
        onCreateTheme={vi.fn()}
        onUpdateTheme={vi.fn()}
        onDeleteTheme={onDeleteTheme}
        onPreviewDraft={vi.fn()}
      />,
    );

    let now = 1_000_000;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const deleteBtn = screen.getByRole("button", { name: /^delete$/i });
      await user.click(deleteBtn);
      expect(onDeleteTheme).not.toHaveBeenCalled();

      // Immediate double-click (< 500ms) is ignored by ConfirmButton guard
      const confirmBtn = screen.getByRole("button", { name: /confirm delete/i });
      now += 100;
      await user.click(confirmBtn);
      expect(onDeleteTheme).not.toHaveBeenCalled();

      // Separate second click (>= 500ms) confirms deletion
      now += 600;
      await user.click(confirmBtn);
      await waitFor(() => {
        expect(onDeleteTheme).toHaveBeenCalledWith(SAVED_CUSTOM_THEME.id);
      });
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("supports initialDuplicateFromId, Save as copy, #RGB normalization, and optional Import/Export", async () => {
    const user = userEvent.setup();
    const onCreateTheme = vi.fn(async (input: SaveCustomThemeInput) =>
      makeCreatedRecord(input, "custom:copy-1.focustheme"),
    );
    const onImportThemeFile = vi.fn(async (_fileName: string, _rawJson: string) => SAVED_CUSTOM_THEME);
    const onExportThemeFile = vi.fn(async (_themeId: string) => {});

    render(
      <ThemeStudioView
        customThemes={[SAVED_CUSTOM_THEME]}
        initialDuplicateFromId={SAVED_CUSTOM_THEME.id}
        onCreateTheme={onCreateTheme}
        onUpdateTheme={vi.fn()}
        onDeleteTheme={vi.fn()}
        onPreviewDraft={vi.fn()}
        onImportThemeFile={onImportThemeFile}
        onExportThemeFile={onExportThemeFile}
      />,
    );

    expect(screen.getByLabelText(/theme name/i)).toHaveValue("Midnight Tea Copy");

    // Enter #RGB shorthand
    const accentHex = screen.getByRole("textbox", { name: /accent color hex/i });
    await user.clear(accentHex);
    await user.type(accentHex, "#5a8");

    await user.click(screen.getByRole("button", { name: /save as copy/i }));
    await waitFor(() => {
      expect(onCreateTheme).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Midnight Tea Copy",
          colors: expect.objectContaining({ "--accent": "#55AA88" }),
        }),
      );
    });

    // Now editing the newly saved copy -> Export is enabled
    const exportBtn = screen.getByRole("button", { name: /^export$/i });
    expect(exportBtn).toBeEnabled();
    await user.click(exportBtn);
    expect(onExportThemeFile).toHaveBeenCalledWith("custom:copy-1.focustheme");

    // Import button triggers file input and passes raw JSON to callback
    const fileInput = screen.getByTestId("import-theme-input") as HTMLInputElement;
    const file = new File(['{"name":"Imported"}'], "imported.focustheme", {
      type: "application/json",
    });
    Object.defineProperty(file, "text", {
      value: async () => '{"name":"Imported"}',
    });
    fireEvent.change(fileInput, { target: { files: [file] } });
    await waitFor(() => {
      expect(onImportThemeFile).toHaveBeenCalledWith("imported.focustheme", '{"name":"Imported"}');
    });
  });

  it("applies initialEditThemeId when customThemes loads asynchronously and after clearing to null", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ThemeStudioView
        customThemes={[]}
        initialEditThemeId={SAVED_CUSTOM_THEME.id}
        onCreateTheme={vi.fn()}
        onUpdateTheme={vi.fn()}
        onDeleteTheme={vi.fn()}
        onPreviewDraft={vi.fn()}
      />,
    );

    const nameInput = screen.getByLabelText(/theme name/i);
    expect(nameInput).toHaveValue("Warm Carbon Copy");

    // customThemes arrives after mount -> pending initialEditThemeId now loads
    rerender(
      <ThemeStudioView
        customThemes={[SAVED_CUSTOM_THEME]}
        initialEditThemeId={SAVED_CUSTOM_THEME.id}
        onCreateTheme={vi.fn()}
        onUpdateTheme={vi.fn()}
        onDeleteTheme={vi.fn()}
        onPreviewDraft={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(nameInput).toHaveValue("Midnight Tea");
    });

    // Clear jump prop to null and edit the draft locally
    rerender(
      <ThemeStudioView
        customThemes={[SAVED_CUSTOM_THEME]}
        initialEditThemeId={null}
        onCreateTheme={vi.fn()}
        onUpdateTheme={vi.fn()}
        onDeleteTheme={vi.fn()}
        onPreviewDraft={vi.fn()}
      />,
    );

    await user.clear(nameInput);
    await user.type(nameInput, "Temp Unsaved Edit");
    expect(nameInput).toHaveValue("Temp Unsaved Edit");

    // Re-setting initialEditThemeId to the same theme ID reloads it
    rerender(
      <ThemeStudioView
        customThemes={[SAVED_CUSTOM_THEME]}
        initialEditThemeId={SAVED_CUSTOM_THEME.id}
        onCreateTheme={vi.fn()}
        onUpdateTheme={vi.fn()}
        onDeleteTheme={vi.fn()}
        onPreviewDraft={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(nameInput).toHaveValue("Midnight Tea");
    });
  });

  it("preserves rgb(), hsl(), and #RRGGBBAA colors from imported custom themes instead of resetting to defaults", async () => {
    const user = userEvent.setup();
    const cssColorTheme: CustomThemeRecord = {
      ...SAVED_CUSTOM_THEME,
      id: "custom:css-colors.focustheme",
      name: "CSS Color Pack",
      colors: {
        "--canvas-bg": "rgb(30, 40, 50)",
        "--accent": "hsl(150, 40%, 60%)",
        "--surface": "#112233CC",
        "--text-primary": "#EEFF",
      },
      swatches: {
        "--swatch-1": "rgb(100, 150, 200)",
        "--swatch-2": "hsl(180, 50%, 50%)",
      },
    };
    const onUpdateTheme = vi.fn(async (id: string, input: SaveCustomThemeInput) => ({
      ...cssColorTheme,
      ...input,
      id,
      author: input.author ?? null,
    }));

    render(
      <ThemeStudioView
        customThemes={[cssColorTheme]}
        initialEditThemeId={cssColorTheme.id}
        onCreateTheme={vi.fn()}
        onUpdateTheme={onUpdateTheme}
        onDeleteTheme={vi.fn()}
        onPreviewDraft={vi.fn()}
      />,
    );

    expect(screen.getByRole("textbox", { name: /canvas background hex/i })).toHaveValue("#1E2832");
    expect(screen.getByRole("textbox", { name: /accent color hex/i })).toHaveValue("#70C299");
    expect(screen.getByRole("textbox", { name: /card \/ surface hex/i })).toHaveValue("#112233");
    expect(screen.getByRole("textbox", { name: /primary text hex/i })).toHaveValue("#EEEEFF");
    expect(screen.getByRole("textbox", { name: /swatch 1 hex/i })).toHaveValue("#6496C8");
    expect(screen.getByRole("textbox", { name: /swatch 2 hex/i })).toHaveValue("#40BFBF");

    await user.click(screen.getByRole("button", { name: /^save theme$/i }));
    await waitFor(() => {
      expect(onUpdateTheme).toHaveBeenCalledWith(
        cssColorTheme.id,
        expect.objectContaining({
          colors: expect.objectContaining({
            "--canvas-bg": "#1E2832",
            "--accent": "#70C299",
            "--surface": "#112233",
            "--text-primary": "#EEEEFF",
          }),
        }),
      );
    });
  });

  it("resets starter dropdown after duplicating or editing so the same starter can be reloaded", async () => {
    const user = userEvent.setup();
    render(
      <ThemeStudioView
        customThemes={[SAVED_CUSTOM_THEME]}
        initialEditThemeId={SAVED_CUSTOM_THEME.id}
        onCreateTheme={vi.fn()}
        onUpdateTheme={vi.fn()}
        onDeleteTheme={vi.fn()}
        onPreviewDraft={vi.fn()}
      />,
    );

    const starterSelect = screen.getByLabelText(/starter template/i) as HTMLSelectElement;
    await user.click(screen.getByRole("button", { name: /^duplicate$/i }));
    expect(starterSelect.value).toBe("");

    // Selecting Blank Dark now fires onChange and loads Blank Dark colors
    await user.selectOptions(starterSelect, "blank-dark");
    expect(starterSelect.value).toBe("blank-dark");
    expect(screen.getByRole("textbox", { name: /accent color hex/i })).toHaveValue("#DF7443");

    // Editing accent clears starterKey so re-selecting Blank Dark resets cleanly
    const accentHex = screen.getByRole("textbox", { name: /accent color hex/i });
    await user.clear(accentHex);
    await user.type(accentHex, "#123456");
    expect(starterSelect.value).toBe("");

    await user.selectOptions(starterSelect, "blank-dark");
    expect(accentHex).toHaveValue("#DF7443");
  });

  it("counts Unicode characters (emojis) rather than UTF-16 code units for the 64-char name limit", async () => {
    const user = userEvent.setup();
    const onCreateTheme = vi.fn(async (input: SaveCustomThemeInput) => makeCreatedRecord(input));

    render(
      <ThemeStudioView
        customThemes={[]}
        onCreateTheme={onCreateTheme}
        onUpdateTheme={vi.fn()}
        onDeleteTheme={vi.fn()}
        onPreviewDraft={vi.fn()}
      />,
    );

    const nameInput = screen.getByLabelText(/theme name/i);
    const valid64Emojis = "🌸".repeat(64);
    expect(valid64Emojis.length).toBe(128);
    fireEvent.change(nameInput, { target: { value: valid64Emojis } });

    await user.click(screen.getByRole("button", { name: /^save theme$/i }));
    await waitFor(() => {
      expect(onCreateTheme).toHaveBeenCalledWith(expect.objectContaining({ name: valid64Emojis }));
    });

    // 65 emojis must fail validation cleanly
    fireEvent.change(nameInput, { target: { value: "🌸".repeat(65) } });
    await user.click(screen.getByRole("button", { name: /^save theme$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/64 characters or fewer/i);
  });

  it("tracks dirty state, supports Ctrl+S save, offers polarity surface helper, and isolates ConfirmButton Escape from preview", async () => {
    const user = userEvent.setup();
    const onCreateTheme = vi.fn(async (input: SaveCustomThemeInput) => makeCreatedRecord(input));
    const onUpdateTheme = vi.fn(async (id: string, input: SaveCustomThemeInput) => ({
      ...SAVED_CUSTOM_THEME,
      ...input,
      id,
      author: input.author ?? null,
    }));
    const onPreviewDraft = vi.fn<(draft: CustomThemeRecord | null) => void>();

    render(
      <ThemeStudioView
        customThemes={[SAVED_CUSTOM_THEME]}
        initialEditThemeId={SAVED_CUSTOM_THEME.id}
        onCreateTheme={onCreateTheme}
        onUpdateTheme={onUpdateTheme}
        onDeleteTheme={vi.fn()}
        onPreviewDraft={onPreviewDraft}
      />,
    );

    // Clean initial state disables Cancel / Reset edits
    expect(screen.getByText("All changes saved")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /cancel \/ reset edits/i })).toBeDisabled();

    // Flipping dark theme to Light surfaces the "Apply Light surfaces" helper while preserving --accent
    const polarityGroup = screen.getByRole("group", { name: /base polarity/i });
    await user.click(within(polarityGroup).getByRole("button", { name: "Light" }));
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /cancel \/ reset edits/i })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: /apply light surfaces/i }));
    expect(screen.getByRole("textbox", { name: /canvas background hex/i })).toHaveValue("#F4F2ED");
    expect(screen.getByRole("textbox", { name: /accent color hex/i })).toHaveValue("#8CCBC2");

    // Pressing Escape on armed Delete disarms Delete WITHOUT killing whole-app preview
    const previewCheckbox = screen.getByRole("checkbox", { name: /preview across whole app/i });
    await user.click(previewCheckbox);
    expect(previewCheckbox).toBeChecked();

    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    const confirmDelete = screen.getByRole("button", { name: /confirm delete/i });
    fireEvent.keyDown(confirmDelete, { key: "Escape" });
    expect(screen.getByRole("button", { name: /^delete$/i })).toBeInTheDocument();
    expect(previewCheckbox).toBeChecked();

    // Ctrl+S triggers save directly
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    await waitFor(() => {
      expect(onUpdateTheme).toHaveBeenCalledTimes(1);
    });
  });
});
