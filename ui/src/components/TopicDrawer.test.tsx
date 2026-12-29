import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { mockApi } from "../test/mockApi";
import type { TopicRecord } from "../types";
import { TopicDrawer } from "./TopicDrawer";

const makeTopic = (id: string, title: string, notesMarkdown: string | null = null): TopicRecord => ({
  id,
  milestoneId: "m1",
  title,
  done: false,
  position: 0,
  completedAt: null,
  notesMarkdown,
  resources: [],
  loggedMinutes: 0,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
});

afterEach(() => {
  vi.useRealTimers();
});

it("flushes notes exactly once when unmounted within the debounce window", async () => {
  vi.useFakeTimers();
  const updateTopicNotes = vi.fn(async (_id: string, _notes: string | null) => makeTopic("t1", "Graphs"));
  mockApi({ updateTopicNotes });

  const { unmount } = render(
    <TopicDrawer
      topic={makeTopic("t1", "Graphs")}
      milestoneTitle="M1"
      onClose={vi.fn()}
      onUpdated={async () => {}}
      onError={vi.fn()}
    />,
  );

  const box = screen.getByLabelText("Topic Markdown notes");
  fireEvent.change(box, { target: { value: "BFS notes" } });
  unmount();

  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(updateTopicNotes).toHaveBeenCalledTimes(1);
  expect(updateTopicNotes).toHaveBeenCalledWith("t1", "BFS notes");
});

it("keeps status Unsaved when newer edits arrive while an earlier save is still in flight", async () => {
  vi.useFakeTimers();
  let resolveFirst: () => void = () => {};
  const updateTopicNotes = vi.fn(
    () =>
      new Promise<TopicRecord>((resolve) => {
        resolveFirst = () => resolve(makeTopic("t1", "Graphs", "v1"));
      }),
  );
  mockApi({ updateTopicNotes });

  render(
    <TopicDrawer
      topic={makeTopic("t1", "Graphs")}
      milestoneTitle="M1"
      onClose={vi.fn()}
      onUpdated={async () => {}}
      onError={vi.fn()}
    />,
  );

  const box = screen.getByLabelText("Topic Markdown notes");
  fireEvent.change(box, { target: { value: "v1" } });
  await act(() => vi.advanceTimersByTimeAsync(600));
  expect(updateTopicNotes).toHaveBeenCalledTimes(1);

  // User keeps typing while v1 save is still in flight.
  fireEvent.change(box, { target: { value: "v1 + v2" } });
  await act(async () => {
    resolveFirst();
    await Promise.resolve();
  });

  expect(screen.getByText("Unsaved")).toBeInTheDocument();
});
