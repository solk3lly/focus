import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ColorSwatches } from "./ColorSwatches";

describe("ColorSwatches", () => {
  it("renders 8 theme-reactive swatch variables instead of raw hex colors", () => {
    render(<ColorSwatches value="#3D6FB3" onChange={vi.fn()} />);

    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(8);
    buttons.forEach((btn, idx) => {
      expect(btn.style.color).toBe(`var(--swatch-${idx + 1})`);
    });
    expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
    expect(buttons[2]).toHaveAttribute("aria-pressed", "false");
  });

  it("emits canonical hex values when swatches are clicked", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ColorSwatches value="#3D6FB3" onChange={onChange} />);

    const buttons = screen.getAllByRole("button");
    await user.click(buttons[0]);
    expect(onChange).toHaveBeenCalledWith("#3D6FB3");

    await user.click(buttons[2]);
    expect(onChange).toHaveBeenCalledWith("#7A5BB0");
  });
});
