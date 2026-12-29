import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CommandPalette } from "./CommandPalette";
import { mockApi } from "../test/mockApi";
import type { GlobalSearchResult, NextUpTopicItem, RoadmapSummary, TimerSyncPayload } from "../types";

const globalSearchMock = vi.fn<() => Promise<GlobalSearchResult[]>>();

const SAMPLE_ROADMAP: RoadmapSummary = {
  id: "rm1",
  subjectId: null,
  name: "Algorithms",
  description: "Trees and graphs",
  color: "#3D6FB3",
  status: "active",
  targetDays: 30,
  defaultTimerStyle: "focus",
  scratchpad: null,
  isPinned: true,
  archivedAt: null,
  totalMilestones: 1,
  completedMilestones: 0,
  totalTopics: 2,
  completedTopics: 0,
  totalMinutes: 45,
};

const SAMPLE_TOPIC: NextUpTopicItem = {
  itemType: "topic",
  topicId: "top1",
  milestoneId: "ms1",
  milestoneTitle: "Shortest Paths",
  roadmapId: "rm1",
  roadmapName: "Algorithms",
  color: "#3D6FB3",
  title: "Dijkstra",
  done: false,
};

const IDLE_TIMER: TimerSyncPayload = {
  mode: "focus",
  phase: "idle",
  isRunning: false,
  recovered: false,
  focusDurationSecs: 1500,
  breakDurationSecs: 300,
  autoStartPomodoro: false,
  phaseTargetSecs: 1500,
  phaseElapsedMs: 0,
  sessionFocusMs: 0,
  interruptions: 0,
  title: "Personal study session",
  roadmapId: null,
  topicId: null,
  serverMonoMs: 0,
};

describe("CommandPalette", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function showModal() {
        this.setAttribute("open", "");
      };
    }
    if (!HTMLDialogElement.prototype.close) {
      HTMLDialogElement.prototype.close = function close() {
        this.removeAttribute("open");
        this.dispatchEvent(new Event("close"));
      };
    }
    globalSearchMock.mockResolvedValue([]);
    mockApi({ globalSearch: globalSearchMock });
  });

  it("parses quick-add tasks with times, typos, and relative dates while leaving bare numbers intact", async () => {
    const user = userEvent.setup();
    const onAddQuickTask = vi.fn().mockResolvedValue(undefined);
    render(
      <CommandPalette
        open
        onClose={vi.fn()}
        onSelectScreen={vi.fn()}
        onOpenRoadmap={vi.fn()}
        roadmaps={[SAMPLE_ROADMAP]}
        availableTopics={[SAMPLE_TOPIC]}
        allTopics={[SAMPLE_TOPIC]}
        todayDate="2026-12-10"
        timer={IDLE_TIMER}
        onStartOrPauseTimer={vi.fn()}
        onStopTimer={vi.fn()}
        onFocusTopic={vi.fn()}
        onAddQuickTask={onAddQuickTask}
      />,
    );

    const input = screen.getByRole("combobox");
    await user.type(input, "add Submit lab tmrw at 4;30 p.m.");
    expect(screen.getByText(/Add task "Submit lab"/)).toBeInTheDocument();
    expect(screen.getByText("2026-12-11 · 16:30")).toBeInTheDocument();

    await user.keyboard("{Enter}");
    expect(onAddQuickTask).toHaveBeenCalledWith("Submit lab", "16:30", "2026-12-11");
  });

  it("queries FTS5 global search and opens topic notes with Shift+Enter or inline Notes button", async () => {
    const user = userEvent.setup();
    const onFocusTopic = vi.fn();
    const onOpenTopicNotes = vi.fn();
    const onOpenRoadmapNotes = vi.fn();
    const remoteHits: GlobalSearchResult[] = [
      {
        kind: "topic_note",
        id: "top1",
        title: "Dijkstra",
        subtitle: "Algorithms · Shortest Paths",
        snippet: "Use a min-heap priority queue for O(E log V)",
        roadmapId: "rm1",
        roadmapName: "Algorithms",
        topicId: "top1",
        milestoneTitle: "Shortest Paths",
        color: "#3D6FB3",
        url: null,
        date: null,
        done: false,
        archived: false,
      },
      {
        kind: "roadmap_scratchpad",
        id: "rm1",
        title: "Algorithms",
        subtitle: "Roadmap scratchpad",
        snippet: "Remember negative weights break Dijkstra",
        roadmapId: "rm1",
        roadmapName: "Algorithms",
        topicId: null,
        milestoneTitle: null,
        color: "#3D6FB3",
        url: null,
        date: null,
        done: null,
        archived: false,
      },
    ];
    globalSearchMock.mockResolvedValue(remoteHits);

    render(
      <CommandPalette
        open
        onClose={vi.fn()}
        onSelectScreen={vi.fn()}
        onOpenRoadmap={vi.fn()}
        onOpenRoadmapNotes={onOpenRoadmapNotes}
        onOpenTopicNotes={onOpenTopicNotes}
        roadmaps={[SAMPLE_ROADMAP]}
        availableTopics={[SAMPLE_TOPIC]}
        allTopics={[SAMPLE_TOPIC]}
        todayDate="2026-12-10"
        timer={IDLE_TIMER}
        onStartOrPauseTimer={vi.fn()}
        onStopTimer={vi.fn()}
        onFocusTopic={onFocusTopic}
        onAddQuickTask={vi.fn()}
      />,
    );

    // Heading must be h2 (never a duplicate h1) and input must expose ARIA combobox attributes.
    expect(screen.getByRole("heading", { level: 2, name: "Search" })).toBeInTheDocument();
    const input = screen.getByRole("combobox");
    expect(input).toHaveAttribute("aria-controls");
    expect(input).toHaveAttribute("aria-activedescendant");

    // Inline Notes button on a topic row opens the topic's notes drawer directly.
    await user.type(input, "Dijkstra");
    await waitFor(() => {
      expect(globalSearchMock).toHaveBeenCalledWith("Dijkstra", 30);
    });
    expect(await screen.findByText(/min-heap priority queue/)).toBeInTheDocument();
    expect(screen.getByText(/negative weights break Dijkstra/)).toBeInTheDocument();

    const notesBtn = screen.getByRole("button", { name: "Notes" });
    await user.click(notesBtn);
    expect(onOpenTopicNotes).toHaveBeenCalledWith("rm1", "top1");
    expect(onFocusTopic).not.toHaveBeenCalled();
  });

  it("supports Shift+Enter on a topic to open notes instead of focusing", async () => {
    const user = userEvent.setup();
    const onFocusTopic = vi.fn();
    const onOpenTopicNotes = vi.fn();

    render(
      <CommandPalette
        open
        onClose={vi.fn()}
        onSelectScreen={vi.fn()}
        onOpenRoadmap={vi.fn()}
        onOpenTopicNotes={onOpenTopicNotes}
        roadmaps={[]}
        availableTopics={[SAMPLE_TOPIC]}
        allTopics={[SAMPLE_TOPIC]}
        todayDate="2026-12-10"
        timer={IDLE_TIMER}
        onStartOrPauseTimer={vi.fn()}
        onStopTimer={vi.fn()}
        onFocusTopic={onFocusTopic}
        onAddQuickTask={vi.fn()}
      />,
    );

    const input = screen.getByRole("combobox");
    await user.type(input, "Shortest Paths");
    await user.keyboard("{Shift>}{Enter}{/Shift}");
    expect(onOpenTopicNotes).toHaveBeenCalledWith("rm1", "top1");
    expect(onFocusTopic).not.toHaveBeenCalled();
  });

  it("renders the dynamic target theme name when nextThemeLabel is passed", () => {
    render(
      <CommandPalette
        open
        onClose={vi.fn()}
        onSelectScreen={vi.fn()}
        onOpenRoadmap={vi.fn()}
        roadmaps={[]}
        availableTopics={[]}
        allTopics={[]}
        todayDate="2026-12-10"
        timer={IDLE_TIMER}
        theme="dark"
        nextThemeLabel="Matcha Cream (Light)"
        onToggleTheme={vi.fn()}
        onStartOrPauseTimer={vi.fn()}
        onStopTimer={vi.fn()}
        onFocusTopic={vi.fn()}
        onAddQuickTask={vi.fn()}
      />,
    );

    expect(screen.getByText("Switch to Matcha Cream (Light)")).toBeInTheDocument();
    expect(screen.queryByText(/Warm Alabaster Light/i)).not.toBeInTheDocument();
  });
});
