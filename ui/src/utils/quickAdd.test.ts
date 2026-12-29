import { describe, expect, it } from "vitest";
import { parseQuickAddTask } from "./quickAdd";

const TODAY = "2026-12-28"; // Monday

describe("parseQuickAddTask", () => {
  it("keeps plain titles with numbers intact (no false-positive times)", () => {
    const cases = [
      "Read chapter 9",
      "CS 101",
      "Solve problem 14",
      "Review pages 100-120",
      "Calculus 2",
      "Lecture 2026",
      "Section 9a",
      "Problem 2a",
      "Python 3.12",
      "Study 20 mins",
      "Room 1430",
      "Ratio 1:2",
      "14:30",
      "tomorrow",
    ];
    for (const raw of cases) {
      expect(parseQuickAddTask(raw, TODAY), raw).toEqual({
        title: raw,
        time: null,
        date: null,
      });
    }
  });

  it("parses explicit 24h and 12h trailing times accurately", () => {
    expect(parseQuickAddTask("Review chapter 3 14:30", TODAY)).toEqual({
      title: "Review chapter 3",
      time: "14:30",
      date: null,
    });
    expect(parseQuickAddTask("Standup 9:00", TODAY)).toEqual({
      title: "Standup",
      time: "09:00",
      date: null,
    });
    expect(parseQuickAddTask("Lab report 230p", TODAY)).toEqual({
      title: "Lab report",
      time: "14:30",
      date: null,
    });
    expect(parseQuickAddTask("Quiz prep 930a", TODAY)).toEqual({
      title: "Quiz prep",
      time: "09:30",
      date: null,
    });
    expect(parseQuickAddTask("Call advisor 9am", TODAY)).toEqual({
      title: "Call advisor",
      time: "09:00",
      date: null,
    });
    expect(parseQuickAddTask("Dinner 7 pm", TODAY)).toEqual({
      title: "Dinner",
      time: "19:00",
      date: null,
    });
    expect(parseQuickAddTask("Midnight deadline 12am", TODAY)).toEqual({
      title: "Midnight deadline",
      time: "00:00",
      date: null,
    });
    expect(parseQuickAddTask("Lunch break 12:00pm", TODAY)).toEqual({
      title: "Lunch break",
      time: "12:00",
      date: null,
    });
  });

  it("handles common typos, separators, punctuation, and connectors", () => {
    // Semicolon typo for colon
    expect(parseQuickAddTask("OS lab 14;30", TODAY)).toEqual({
      title: "OS lab",
      time: "14:30",
      date: null,
    });
    expect(parseQuickAddTask("Study 9;30pm", TODAY)).toEqual({
      title: "Study",
      time: "21:30",
      date: null,
    });
    // Dot with meridiem or connector
    expect(parseQuickAddTask("Physics tutoring 9.30 p.m.", TODAY)).toEqual({
      title: "Physics tutoring",
      time: "21:30",
      date: null,
    });
    expect(parseQuickAddTask("Meeting at 14.30", TODAY)).toEqual({
      title: "Meeting",
      time: "14:30",
      date: null,
    });
    expect(parseQuickAddTask("Call mom @9p", TODAY)).toEqual({
      title: "Call mom",
      time: "21:00",
      date: null,
    });
    expect(parseQuickAddTask("Submit essay by 11:59 pm.", TODAY)).toEqual({
      title: "Submit essay",
      time: "23:59",
      date: null,
    });
    // Typo meridiem (p.m, a m, pm!, single-digit minute with meridiem)
    expect(parseQuickAddTask("Gym at 6:5pm!", TODAY)).toEqual({
      title: "Gym",
      time: "18:05",
      date: null,
    });
    expect(parseQuickAddTask("Submit lab at noon", TODAY)).toEqual({
      title: "Submit lab",
      time: "12:00",
      date: null,
    });
    expect(parseQuickAddTask("Deploy by midnight", TODAY)).toEqual({
      title: "Deploy",
      time: "00:00",
      date: null,
    });
  });

  it("handles leading times and time ranges", () => {
    expect(parseQuickAddTask("14:30 Math lecture", TODAY)).toEqual({
      title: "Math lecture",
      time: "14:30",
      date: null,
    });
    expect(parseQuickAddTask("@9am Morning review", TODAY)).toEqual({
      title: "Morning review",
      time: "09:00",
      date: null,
    });
    expect(parseQuickAddTask("OS Lab 14:00-15:30", TODAY)).toEqual({
      title: "OS Lab",
      time: "14:00",
      date: null,
    });
    expect(parseQuickAddTask("Study group 2pm - 4pm", TODAY)).toEqual({
      title: "Study group",
      time: "14:00",
      date: null,
    });
  });

  it("parses relative and explicit dates with typo tolerance", () => {
    expect(parseQuickAddTask("Submit essay tomorrow 5pm", TODAY)).toEqual({
      title: "Submit essay",
      time: "17:00",
      date: "2026-12-29",
    });
    expect(parseQuickAddTask("Lab report tmrw at 9:30am", TODAY)).toEqual({
      title: "Lab report",
      time: "09:30",
      date: "2026-12-29",
    });
    expect(parseQuickAddTask("Read paper tommorrow", TODAY)).toEqual({
      title: "Read paper",
      time: null,
      date: "2026-12-29",
    });
    expect(parseQuickAddTask("Revision tonight 8pm", TODAY)).toEqual({
      title: "Revision",
      time: "20:00",
      date: "2026-12-28",
    });
    expect(parseQuickAddTask("Exam prep 2027-01-05 10:00", TODAY)).toEqual({
      title: "Exam prep",
      time: "10:00",
      date: "2027-01-05",
    });
    // Today is Mon Dec 28 -> next Fri is Jan 1, 2027
    expect(parseQuickAddTask("Dentist on fri 2pm", TODAY)).toEqual({
      title: "Dentist",
      time: "14:00",
      date: "2027-01-01",
    });
  });

  it("rejects out-of-range invalid times safely", () => {
    expect(parseQuickAddTask("Check code 25:00", TODAY)).toEqual({
      title: "Check code 25:00",
      time: null,
      date: null,
    });
    expect(parseQuickAddTask("Check code 14:75", TODAY)).toEqual({
      title: "Check code 14:75",
      time: null,
      date: null,
    });
    expect(parseQuickAddTask("Check code 13pm", TODAY)).toEqual({
      title: "Check code 13pm",
      time: null,
      date: null,
    });
    expect(parseQuickAddTask("Check code 0am", TODAY)).toEqual({
      title: "Check code 0am",
      time: null,
      date: null,
    });
  });
});
