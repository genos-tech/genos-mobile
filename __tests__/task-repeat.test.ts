/** The rules of a repeat: what is read, what is sent, and which dates follow. */
import {
    datesAfter,
    nextDates,
    type RepeatRule,
    ruleBody,
    startRule,
    toRepeat,
    toRepeatBrief,
} from "@shared/task-repeat";

const rule = (over: Partial<RepeatRule>): RepeatRule => ({
    frequency: "monthly",
    weekdays: [],
    monthDay: 25,
    daysBefore: 0,
    ...over,
});

test("a month that is too short uses its last day", () => {
    expect(datesAfter(rule({ monthDay: 31 }), "2027-01-31", 3)).toEqual([
        "2027-02-28",
        "2027-03-31",
        "2027-04-30",
    ]);
});

test("weekdays skip the weekend, and weekly counts Monday as 0", () => {
    // 2026-12-25 is a Friday.
    expect(datesAfter(rule({ frequency: "weekdays" }), "2026-12-25", 2)).toEqual([
        "2026-12-28",
        "2026-12-29",
    ]);
    expect(datesAfter(rule({ frequency: "weekly", weekdays: [0, 3] }), "2026-12-25", 2)).toEqual([
        "2026-12-28",
        "2026-12-31",
    ]);
});

test("a rule that is not whole has no dates", () => {
    expect(datesAfter(rule({ frequency: "weekly", weekdays: [] }), "2026-12-25", 2)).toEqual([]);
});

test("the next dates come after today, the task's date and what the repeat has reached", () => {
    expect(nextDates(rule({}), "2026-12-27", "2027-02-25", null, 1)).toEqual(["2027-03-25"]);
    // A due date that has passed does not bring passed dates back.
    expect(nextDates(rule({}), "2026-12-27", "2026-01-25", null, 1)).toEqual(["2027-01-25"]);
    const repeat = toRepeat({
        frequency: "monthly",
        monthDay: 25,
        state: "active",
        date: "2026-12-25",
        nextDate: "2027-03-25",
    })!;
    expect(nextDates(rule({}), "2026-12-27", null, repeat, 1)).toEqual(["2027-03-25"]);
});

test("only what the frequency uses is sent", () => {
    const all = rule({ weekdays: [3, 0], daysBefore: 3 });
    expect(ruleBody({ ...all, frequency: "daily" })).toEqual({ frequency: "daily" });
    expect(ruleBody({ ...all, frequency: "weekly" })).toEqual({
        frequency: "weekly",
        weekdays: [0, 3],
        daysBefore: 3,
    });
    expect(ruleBody(all)).toEqual({ frequency: "monthly", monthDay: 25, daysBefore: 3 });
});

test("it starts monthly on the day of the due date", () => {
    expect(startRule(null, "2026-12-25")).toEqual(rule({ weekdays: [4] }));
});

test("a frequency this version does not know reads as no repeat", () => {
    expect(toRepeatBrief({ frequency: "yearly", state: "active" })).toBeNull();
    expect(toRepeatBrief(null)).toBeNull();
});

test("the newest earlier task can be one that this person may not open", () => {
    const read = (earlierOpen: unknown) =>
        toRepeat({ frequency: "daily", state: "paused", earlierOpen })!;
    expect(read({ count: 2, taskId: null }).earlierOpen).toEqual({ count: 2, taskId: null });
    expect(read({ count: 1, taskId: 7 }).earlierOpen).toEqual({ count: 1, taskId: "7" });
    expect(read({ count: 0, taskId: null }).earlierOpen).toBeNull();
});
