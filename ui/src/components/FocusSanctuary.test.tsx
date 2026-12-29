import { act, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { mockApi } from "../test/mockApi";
import { FocusSanctuary } from "./FocusSanctuary";

it("leaves keyboard focus alone while the clock ticks", async () => {
  mockApi({
    setDisplayAwake: (async () => {}) as never,
    onPhaseTransition: async () => () => {},
  });
  // App re-renders every second and passes a new onExitFullscreen each time.
  const view = (open: boolean, secs: number) => (
    <>
      <button type="button">Open</button>
      <FocusSanctuary
        open={open}
        timer={null}
        settings={null}
        displaySecs={secs}
        onStartTimer={vi.fn()}
        onPauseTimer={vi.fn()}
        onStopTimer={vi.fn()}
        onAddTime={vi.fn()}
        onSkipBreak={vi.fn()}
        theme="light"
        onToggleTheme={vi.fn()}
        onExitFullscreen={() => {}}
      />
    </>
  );
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

  const { rerender } = render(view(false, 1500));
  const opener = screen.getByRole("button", { name: "Open" });
  opener.focus();
  rerender(view(true, 1500));
  await settle();
  const buttons = Array.from(screen.getByRole("dialog").querySelectorAll<HTMLElement>("button:enabled"));
  expect(buttons[0]).toHaveFocus();

  const last = buttons[buttons.length - 1];
  last.focus();
  rerender(view(true, 1499));
  await settle();
  expect(last).toHaveFocus();

  rerender(view(false, 1498));
  expect(opener).toHaveFocus();
});

it("displays custom session durations from timer instead of stale settings defaults and does not strict-lock during Pomodoro break", async () => {
  const { default: userEvent } = await import("@testing-library/user-event");
  const onExitFullscreen = vi.fn();
  mockApi({
    setDisplayAwake: (async () => {}) as never,
    onPhaseTransition: async () => () => {},
  });

  render(
    <FocusSanctuary
      open={true}
      timer={{
        mode: "pomodoro",
        phase: "break",
        isRunning: true,
        recovered: false,
        focusDurationSecs: 45 * 60,
        breakDurationSecs: 10 * 60,
        autoStartPomodoro: false,
        phaseTargetSecs: 10 * 60,
        phaseElapsedMs: 0,
        sessionFocusMs: 45 * 60 * 1000,
        interruptions: 0,
        title: "Deep work",
        roadmapId: null,
        topicId: null,
        serverMonoMs: 0,
      }}
      settings={{
        focusDurationMins: 25,
        breakDurationMins: 5,
        strictFocus: true,
        timerIncrementMins: 10,
      } as never}
      displaySecs={600}
      onStartTimer={vi.fn()}
      onPauseTimer={vi.fn()}
      onStopTimer={vi.fn()}
      onAddTime={vi.fn()}
      onSkipBreak={vi.fn()}
      theme="dark"
      onToggleTheme={vi.fn()}
      onExitFullscreen={onExitFullscreen}
    />,
  );

  // Shows active session's 45m / 10m instead of Settings' 25m / 5m.
  expect(screen.getByText("45m / 10m")).toBeInTheDocument();
  expect(screen.queryByText("25m / 5m")).not.toBeInTheDocument();

  // During break, Exit fullscreen should exit directly without strict confirmation.
  await userEvent.click(screen.getByRole("button", { name: "Exit fullscreen" }));
  expect(onExitFullscreen).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
});
