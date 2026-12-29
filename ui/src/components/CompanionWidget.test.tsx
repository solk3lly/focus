import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { mockApi } from "../test/mockApi";
import type { NextUpTopicItem, TimerSyncPayload, TodayOverview } from "../types";
import { CompanionWidget } from "./CompanionWidget";

const topic = (id: string, roadmapName: string, title: string): NextUpTopicItem => ({
  itemType: "topic",
  topicId: id,
  milestoneId: "m",
  milestoneTitle: "Basics",
  roadmapId: roadmapName,
  roadmapName,
  color: "#000",
  title,
  done: false,
});
const loops = topic("a", "Python", "Loops");
const bonds = topic("b", "Chemistry", "Bonds");

function setup(timer: Partial<TimerSyncPayload> = {}, topics = [loops, bonds]) {
  const setFloatExpanded = vi.fn(async () => {});
  const requestFullscreen = vi.fn(async () => {});
  mockApi({ setFloatExpanded, requestFullscreen });
  const onFocusTopic = vi.fn();
  const onNamePersonal = vi.fn();
  render(
    <CompanionWidget
      timer={{ phase: "idle", isRunning: false, title: "", ...timer } as TimerSyncPayload}
      displaySecs={1500}
      overview={{ nextUp: [loops], allAvailableTopics: topics } as unknown as TodayOverview}
      roadmaps={[]}
      timezone="UTC"
      error={null}
      onDismissError={vi.fn()}
      theme="dark"
      onToggleTheme={vi.fn()}
      onStartOrPause={vi.fn()}
      onStop={vi.fn()}
      onToggleOneOff={vi.fn()}
      onToggleSchedule={vi.fn()}
      onToggleTopic={vi.fn()}
      onFocusTopic={onFocusTopic}
      onNamePersonal={onNamePersonal}
    />,
  );
  return { onFocusTopic, onNamePersonal, requestFullscreen, setFloatExpanded };
}
beforeEach(() => localStorage.clear());

const search = () => screen.getByRole("textbox", { name: /^Search all topics/ });

it("opens the checklist from the Studying line and finds topics that are not today's goals", async () => {
  const { onFocusTopic, setFloatExpanded } = setup();
  await userEvent.click(screen.getByRole("button", { name: /^Studying:/ }));
  expect(setFloatExpanded).toHaveBeenCalledWith(true);
  expect(search()).toHaveFocus();
  expect(screen.getByText("Loops")).toBeInTheDocument();
  expect(screen.queryByText("Bonds")).toBeNull();

  await userEvent.type(search(), "chem");
  expect(screen.queryByText("Loops")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Focus on Bonds" }));
  expect(onFocusTopic).toHaveBeenCalledWith(bonds);
  expect(search()).toHaveValue("");
});

it("puts topics whose own name matches first", async () => {
  const { onFocusTopic } = setup({}, [topic("c", "Loops course", "Intro"), loops]);
  await userEvent.click(screen.getByRole("button", { name: /^Studying:/ }));
  await userEvent.type(search(), "loops{Enter}");
  expect(onFocusTopic).toHaveBeenCalledWith(loops);
});

it("names a personal session when no topic matches", async () => {
  const { onNamePersonal } = setup();
  await userEvent.click(screen.getByRole("button", { name: /^Studying:/ }));
  await userEvent.type(search(), " Essay draft {Enter}");
  expect(onNamePersonal).toHaveBeenCalledWith("Essay draft");
});

it("goes back to personal study", async () => {
  const { onNamePersonal } = setup({ topicId: "a", title: "Loops" });
  await userEvent.click(screen.getByRole("button", { name: "Switch to personal study" }));
  expect(onNamePersonal).toHaveBeenCalledWith("Personal study session");
});

it("does not change the topic during a session", async () => {
  const { onFocusTopic, onNamePersonal } = setup({ phase: "focus", isRunning: true, topicId: "b", title: "Bonds" });
  expect(screen.getByRole("button", { name: /^Studying:/ })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Switch to personal study" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Expand Today's Plan" }));
  expect(screen.queryByRole("button", { name: /^Focus on/ })).toBeNull();
  await userEvent.type(search(), "loops{Enter}");
  expect(screen.queryByText(/without a roadmap/)).toBeNull();
  expect(onFocusTopic).not.toHaveBeenCalled();
  expect(onNamePersonal).not.toHaveBeenCalled();
});

it("asks for the fullscreen timer", async () => {
  const { requestFullscreen } = setup();
  await userEvent.click(screen.getByRole("button", { name: "Fullscreen timer" }));
  expect(requestFullscreen).toHaveBeenCalledTimes(1);
});

it("shows Skip break during Pomodoro break and supports Space shortcut to start/pause", async () => {
  const onSkipBreak = vi.fn();
  const onStartOrPause = vi.fn();
  mockApi({ setFloatExpanded: async () => {}, requestFullscreen: async () => {} });
  render(
    <CompanionWidget
      timer={{
        mode: "pomodoro",
        phase: "break",
        isRunning: true,
        title: "Loops",
        phaseTargetSecs: 300,
      } as TimerSyncPayload}
      displaySecs={240}
      overview={{ todayDate: "2026-12-28", nextUp: [], allAvailableTopics: [] } as unknown as TodayOverview}
      roadmaps={[]}
      timezone="UTC"
      error={null}
      onDismissError={vi.fn()}
      theme="dark"
      onToggleTheme={vi.fn()}
      onStartOrPause={onStartOrPause}
      onStop={vi.fn()}
      onSkipBreak={onSkipBreak}
      onToggleOneOff={vi.fn()}
      onToggleSchedule={vi.fn()}
      onToggleTopic={vi.fn()}
      onFocusTopic={vi.fn()}
      onNamePersonal={vi.fn()}
    />,
  );

  const skipBtn = screen.getByRole("button", { name: "Skip break" });
  await userEvent.click(skipBtn);
  expect(onSkipBreak).toHaveBeenCalledTimes(1);

  skipBtn.blur();
  await userEvent.keyboard(" ");
  expect(onStartOrPause).toHaveBeenCalledTimes(1);
});

it("quick-adds a task with parsed time from expanded Today's Plan and offers inline Add time on ticked topics", async () => {
  const onCreateOneOff = vi.fn(async () => true);
  const logSession = vi.fn(async () => ({ id: "s-add" }) as never);
  const toggleTopic = vi.fn(async () => ({ topic: { id: "a", done: true }, milestoneStatus: "partial" }) as never);
  mockApi({
    setFloatExpanded: async () => {},
    requestFullscreen: async () => {},
    toggleTopic,
    logSession,
  });

  render(
    <CompanionWidget
      timer={{ phase: "idle", isRunning: false, title: "" } as TimerSyncPayload}
      displaySecs={1500}
      overview={{ todayDate: "2026-12-28", nextUp: [loops], allAvailableTopics: [loops] } as unknown as TodayOverview}
      roadmaps={[]}
      timezone="UTC"
      error={null}
      onDismissError={vi.fn()}
      theme="dark"
      onToggleTheme={vi.fn()}
      onStartOrPause={vi.fn()}
      onStop={vi.fn()}
      onToggleOneOff={vi.fn()}
      onToggleSchedule={vi.fn()}
      onToggleTopic={vi.fn()}
      onCreateOneOff={onCreateOneOff}
      onDataChanged={async () => {}}
      canAddTime={() => true}
      onError={vi.fn()}
      onFocusTopic={vi.fn()}
      onNamePersonal={vi.fn()}
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: "Expand Today's Plan" }));
  const addInput = screen.getByPlaceholderText(/Add a task/i);
  await userEvent.type(addInput, "Read chapter 3 14:30{Enter}");
  expect(onCreateOneOff).toHaveBeenCalledWith("Read chapter 3", "14:30", null);

  await userEvent.click(screen.getByRole("checkbox", { name: "Mark Loops done" }));
  await userEvent.click(await screen.findByRole("button", { name: "Add time" }));
  await userEvent.click(screen.getByRole("button", { name: "Add 30 minutes" }));
  expect(logSession).toHaveBeenCalledWith(
    expect.objectContaining({ title: "Loops", topicId: "a", roadmapId: "Python", durationMinutes: 30 }),
  );
});

it("uses --accent-fg and the timer font class for the running clock and status label", () => {
  setup({ mode: "focus", phase: "focus", isRunning: true, title: "Loops" });
  const clock = screen.getByText("25:00");
  expect(clock).toHaveClass("focus-widget-digits");
  expect(clock).not.toHaveClass("font-mono");
  expect(clock.style.color).toBe("var(--accent-fg)");
  expect(screen.getByText("Focusing").style.color).toBe("var(--accent-fg)");
});
