import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { mockApi } from "../test/mockApi";
import type { AnalyticsOverview, SessionRecord, TodayOverview } from "../types";
import { AnalyticsScreen } from "./AnalyticsScreen";

function session(localDate: string, durationMinutes: number): SessionRecord {
  return {
    id: localDate,
    roadmapId: null,
    subjectId: null,
    topicId: null,
    title: "Graph practice",
    mode: "focus",
    durationMinutes,
    interruptions: 0,
    notes: null,
    localDate,
    createdAt: `${localDate}T10:00:00Z`,
    updatedAt: `${localDate}T10:00:00Z`,
  };
}

function renderAnalytics(sessions: SessionRecord[]) {
  mockApi({
    getAnalyticsOverview: async () =>
      ({
        stats: { dailyGoalMinutes: 60, yearlyGoalHours: 100, todayMinutes: 0, yearMinutes: 0 },
        todayDate: "2026-12-20",
        consistencyPercent: 0,
        activeDaysLast30: 0,
        heatmapDays: [],
        roadmapBreakdown: [],
      }) as unknown as AnalyticsOverview,
    listSessions: async () => sessions,
  });
  render(
    <AnalyticsScreen
      overview={{ todayDate: "2026-12-20", weekTotalMinutes: 0 } as TodayOverview}
      roadmaps={[]}
      timezone="UTC"
      refreshSignal={0}
      onOpenRoadmap={vi.fn()}
      onError={vi.fn()}
    />,
  );
}

it("shows no percentage when last month has no sessions", async () => {
  renderAnalytics([session("2026-12-10", 60)]);
  expect(await screen.findByText("No data last month")).toBeInTheDocument();
  expect(screen.queryByText(/\+100%/)).not.toBeInTheDocument();
});

it("compares this month with last month", async () => {
  renderAnalytics([session("2026-12-10", 90), session("2026-11-10", 60)]);
  expect(await screen.findByText("vs. 1.0h last month (+50%)")).toBeInTheDocument();
});

it("recomputes peak hours when timezone changes and avoids fake 100% adherence when nothing is planned", async () => {
  const s = session("2026-12-10", 60); // 10:00Z -> 10:00 UTC, 16:00 Asia/Dhaka (+06)
  mockApi({
    getAnalyticsOverview: async () =>
      ({
        stats: {
          dailyGoalMinutes: 60,
          yearlyGoalHours: 100,
          todayMinutes: 60,
          yearMinutes: 60,
          totalMinutes: 60,
          displayStreak: 1,
          longestStreak: 1,
          allTimeCompletedMilestones: 3,
          allTimeCompletedTopics: 6,
        },
        todayDate: "2026-12-20",
        consistencyPercent: 100,
        activeDaysLast30: 1,
        heatmapDays: [],
        roadmapBreakdown: [],
        plannedWeekMinutes: 0,
      }) as unknown as AnalyticsOverview,
    listSessions: async () => [s],
    listRoadmaps: async () => [
      {
        id: "r1",
        archivedAt: null,
        totalMilestones: 2,
        completedMilestones: 1,
        totalTopics: 4,
        completedTopics: 2,
      },
      {
        id: "r2",
        archivedAt: "2026-11-01T00:00:00Z",
        totalMilestones: 3,
        completedMilestones: 2,
        totalTopics: 6,
        completedTopics: 4,
      },
    ] as never,
  });

  const { rerender } = render(
    <AnalyticsScreen
      overview={{ todayDate: "2026-12-20", weekTotalMinutes: 60 } as TodayOverview}
      roadmaps={[
        {
          id: "r1",
          archivedAt: null,
          totalMilestones: 2,
          completedMilestones: 1,
          totalTopics: 4,
          completedTopics: 2,
        } as never,
      ]}
      timezone="UTC"
      refreshSignal={0}
      onOpenRoadmap={vi.fn()}
      onError={vi.fn()}
    />,
  );

  // Completed topics denominator includes archived roadmaps (6 / 10, not 6 / 6).
  expect(await screen.findByText("6 / 10")).toBeInTheDocument();

  // Switch to Patterns tab
  const { fireEvent } = await import("@testing-library/react");
  fireEvent.click(screen.getByRole("tab", { name: "Patterns" }));
  expect(screen.getByText("—")).toBeInTheDocument();
  expect(screen.queryByText("100%")).not.toBeInTheDocument();
  expect(document.querySelector('[data-tip="10:00 — 1h 0m"]')).not.toBeNull();

  // Re-render with Asia/Dhaka (+06:00): 10:00Z must move to 16:00.
  rerender(
    <AnalyticsScreen
      overview={{ todayDate: "2026-12-20", weekTotalMinutes: 60 } as TodayOverview}
      roadmaps={[
        {
          id: "r1",
          archivedAt: null,
          totalMilestones: 2,
          completedMilestones: 1,
          totalTopics: 4,
          completedTopics: 2,
        } as never,
      ]}
      timezone="Asia/Dhaka"
      refreshSignal={0}
      onOpenRoadmap={vi.fn()}
      onError={vi.fn()}
    />,
  );
  expect(document.querySelector('[data-tip="16:00 — 1h 0m"]')).not.toBeNull();
});

it("filters Patterns and Roadmaps by period and displays Strict Focus interruption metrics", async () => {
  const { default: userEvent } = await import("@testing-library/user-event");
  const recent: SessionRecord = {
    ...session("2026-12-18", 60),
    id: "s-recent",
    roadmapId: "r1",
    interruptions: 2,
  };
  const old: SessionRecord = {
    ...session("2026-09-01", 120),
    id: "s-old",
    roadmapId: "r1",
    interruptions: 0,
  };
  mockApi({
    getAnalyticsOverview: async () =>
      ({
        stats: {
          dailyGoalMinutes: 60,
          yearlyGoalHours: 100,
          todayMinutes: 0,
          yearMinutes: 180,
          totalMinutes: 180,
          displayStreak: 1,
          longestStreak: 1,
          allTimeCompletedMilestones: 0,
          allTimeCompletedTopics: 0,
        },
        todayDate: "2026-12-20",
        consistencyPercent: 50,
        activeDaysLast30: 1,
        heatmapDays: [],
        roadmapBreakdown: [
          {
            roadmapId: "r1",
            name: "Algorithms",
            color: "#3D6FB3",
            status: "active",
            totalMinutes: 180,
            sessionCount: 2,
            completedTopics: 1,
            totalTopics: 4,
            targetDays: 30,
            paceLabel: "On pace",
          },
        ],
        plannedWeekMinutes: 60,
      }) as unknown as AnalyticsOverview,
    listSessions: async () => [recent, old],
    listRoadmaps: async () => [],
  });

  render(
    <AnalyticsScreen
      overview={{ todayDate: "2026-12-20", weekTotalMinutes: 60 } as TodayOverview}
      roadmaps={[]}
      timezone="UTC"
      refreshSignal={0}
      onOpenRoadmap={vi.fn()}
      onError={vi.fn()}
    />,
  );

  await userEvent.click(await screen.findByRole("tab", { name: "Patterns" }));
  // All-time: 2 sessions, 1 clean (50%), 2 interruptions
  expect(screen.getByText(/50% clean/i)).toBeInTheDocument();
  expect(screen.getByText(/2 interruptions/i)).toBeInTheDocument();

  // Switch period to 7D -> only recent session remains (0% clean, 2 interruptions, 1 session total)
  await userEvent.click(screen.getByRole("button", { name: "7D" }));
  expect(screen.getByText(/0% clean/i)).toBeInTheDocument();

  // Switch to Roadmaps tab -> still filtered to 7D (1.0h instead of 3.0h)
  await userEvent.click(screen.getByRole("tab", { name: "Roadmaps" }));
  expect(screen.getByText("1.0h")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "All" }));
  expect(screen.getByText("3.0h")).toBeInTheDocument();
});
