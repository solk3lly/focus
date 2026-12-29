import { afterEach, expect, it, vi } from "vitest";
import { playCompletionChime } from "./chime";

const originalAudioContext = window.AudioContext;

afterEach(() => {
  window.AudioContext = originalAudioContext;
});

it("resumes a suspended AudioContext before playing tones", async () => {
  const resume = vi.fn(async () => {});
  const start = vi.fn();
  const stop = vi.fn();
  const close = vi.fn(async () => {});

  class MockAudioContext {
    state = "suspended";
    currentTime = 0;
    destination = {};
    resume = resume;
    close = close;
    createOscillator = () => ({
      type: "sine",
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start,
      stop,
    });
    createGain = () => ({
      gain: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    });
  }

  window.AudioContext = MockAudioContext as unknown as typeof AudioContext;
  playCompletionChime();
  await Promise.resolve();
  expect(resume).toHaveBeenCalledTimes(1);
  expect(start).toHaveBeenCalled();
});
