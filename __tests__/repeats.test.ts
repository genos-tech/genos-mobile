import { isDueOn, nextDue, ruleOf, specOf } from "@shared/repeats";

/** The days of the first weeks or months after its start that a rule is due on. */
const days = (rule: string, start: string, most: number) => {
    const found: string[] = isDueOn(`RRULE:${rule}`, start, start) ? [start] : [];
    for (let day = nextDue(`RRULE:${rule}`, start, start); day && found.length < most; ) {
        found.push(day);
        day = nextDue(`RRULE:${rule}`, start, day);
    }
    return found;
};

test.each([
    ["FREQ=DAILY", "2026-12-30", ["2026-12-30", "2026-12-31", "2027-01-01"]],
    ["FREQ=DAILY;INTERVAL=3", "2026-02-26", ["2026-02-26", "2026-03-01", "2026-03-04"]],
    ["FREQ=WEEKLY", "2026-12-26", ["2026-12-26", "2027-01-02", "2027-01-09"]],
    // From a Wednesday: Monday is in the same week of seven days.
    ["FREQ=WEEKLY;BYDAY=MO,WE", "2026-12-23", ["2026-12-23", "2026-12-28", "2026-12-30"]],
    [
        "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE",
        "2026-12-23",
        ["2026-12-23", "2026-12-28", "2027-01-06"],
    ],
    // The first day need not be one of them.
    ["FREQ=WEEKLY;BYDAY=FR", "2026-12-23", ["2026-12-25", "2027-01-01", "2027-01-08"]],
    ["FREQ=MONTHLY", "2026-01-31", ["2026-01-31", "2026-03-31", "2026-05-31"]],
    ["FREQ=MONTHLY;INTERVAL=2", "2026-11-05", ["2026-11-05", "2027-01-05", "2027-03-05"]],
    ["FREQ=YEARLY", "2024-02-29", ["2024-02-29", "2028-02-29", "2032-02-29"]],
])("%s from %s", (rule, start, expected) => {
    expect(days(rule, start, 3)).toEqual(expected);
});

test.each([
    ["FREQ=DAILY;COUNT=2", "2026-12-26", ["2026-12-26", "2026-12-27"]],
    ["FREQ=WEEKLY;BYDAY=MO,WE;COUNT=3", "2026-12-23", ["2026-12-23", "2026-12-28", "2026-12-30"]],
    ["FREQ=MONTHLY;COUNT=2", "2026-01-31", ["2026-01-31"]],
    // The last day is one of them, in both ways it is written.
    ["FREQ=DAILY;UNTIL=20261227", "2026-12-26", ["2026-12-26", "2026-12-27"]],
    ["FREQ=DAILY;UNTIL=20261227T145959Z", "2026-12-26", ["2026-12-26", "2026-12-27"]],
])("%s from %s is over after that", (rule, start, expected) => {
    // Every month counts for the monthly one, as in the web app, also one without that day.
    expect(days(rule, start, 9)).toEqual(expected);
});

test("what cannot be read is never due", () => {
    for (const rule of ["", "RRULE:", "RRULE:FREQ=HOURLY", "FREQ=DAILY"]) {
        expect(isDueOn(rule, "2026-12-26", "2026-12-26")).toBe(false);
        expect(nextDue(rule, "2026-12-26", "2026-12-26")).toBeNull();
    }
    expect(isDueOn("RRULE:FREQ=DAILY", "someday", "2026-12-26")).toBe(false);
    expect(isDueOn("RRULE:FREQ=DAILY", "2026-12-27", "2026-12-26")).toBe(false);
});

describe("a rule as the person sets it", () => {
    test("is read and written back as the web app writes it", () => {
        for (const rule of [
            "RRULE:FREQ=DAILY",
            "RRULE:FREQ=DAILY;INTERVAL=3;COUNT=10",
            "RRULE:FREQ=WEEKLY;BYDAY=SU,TU,SA",
            "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;UNTIL=20271231",
            "RRULE:FREQ=MONTHLY",
            "RRULE:FREQ=YEARLY;UNTIL=20300101",
        ]) {
            expect(ruleOf(specOf(rule)!)).toBe(rule);
        }
    });

    test("an end with a time is its day, and a rule that is not one is null", () => {
        expect(specOf("RRULE:FREQ=DAILY;UNTIL=20271231T145959Z")!.ends).toEqual({
            kind: "on",
            day: "2027-12-31",
        });
        expect(specOf("RRULE:FREQ=HOURLY")).toBeNull();
        expect(specOf("")).toBeNull();
    });

    test("days are written once and in order, and only for a weekly one", () => {
        const spec = { interval: 1, ends: { kind: "never" } } as const;
        expect(ruleOf({ ...spec, every: "WEEKLY", weekdays: [5, 1, 5] })).toBe(
            "RRULE:FREQ=WEEKLY;BYDAY=MO,FR"
        );
        expect(ruleOf({ ...spec, every: "DAILY", weekdays: [1] })).toBe("RRULE:FREQ=DAILY");
    });
});
