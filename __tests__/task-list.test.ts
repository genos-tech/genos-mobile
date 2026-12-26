import {
    byDay,
    byStatus,
    daysUntil,
    dueTone,
    finds,
    matches,
    statusChoices,
    statusName,
    stillOpen,
    topLevel,
    urgency,
} from "@shared/task-list";
import type { CustomStatus, TaskRow } from "@shared/task-server";

const row = (id: number, over: Partial<TaskRow> = {}): TaskRow => ({
    id: String(id),
    displayId: `KSK-${id}`,
    title: `Task ${id}`,
    status: "Open",
    customStatus: null,
    priority: null,
    assignee: null,
    due: null,
    parentId: null,
    projectId: 1,
    projectName: "",
    isMilestone: false,
    milestoneId: null,
    ...over,
});
const ids = (rows: TaskRow[]) => rows.map((one) => one.id);
/** Thursday, in the middle of the day where the person is. */
const TODAY = new Date(2026, 11, 24, 13).getTime();

test("days are counted by the calendar, also over a clock change", () => {
    expect(daysUntil("2026-12-24", TODAY)).toBe(0);
    expect(daysUntil("2026-12-23", TODAY)).toBe(-1);
    expect(daysUntil("2027-01-01", TODAY)).toBe(8);
    expect(daysUntil("2026-03-30", new Date(2026, 2, 28, 23, 59).getTime())).toBe(2);
});

test("nothing that is finished is late", () => {
    const due = "2026-12-20";
    expect(dueTone(row(1, { due }), TODAY)).toBe("late");
    expect(dueTone(row(1, { due: "2026-12-24" }), TODAY)).toBe("today");
    expect(dueTone(row(1, { due, status: "Closed" }), TODAY)).toBe("plain");
    expect(dueTone(row(1), TODAY)).toBe("plain");
});

test("my tasks by day: the next due first, then the most urgent, then the newest", () => {
    const rows = [
        row(1),
        row(2, { due: "2026-12-30" }),
        row(3, { due: "2026-12-26", priority: "Low" }),
        row(4, { due: "2026-12-26", priority: "Critical" }),
        row(5, { due: "2026-12-24" }),
        row(6, { due: "2026-12-01" }),
        row(7),
    ];
    expect(byDay(rows, TODAY).map(({ key, rows: some }) => [key, ids(some)])).toEqual([
        ["late", ["6"]],
        ["today", ["5"]],
        ["later", ["4", "3", "2"]],
        ["none", ["7", "1"]],
    ]);
});

test("statuses keep the order of the web app, and an empty one is left out", () => {
    const rows = [row(1, { status: "Pending" }), row(2, { status: "WIP" }), row(3)];
    expect(byStatus(rows).map(({ key }) => key)).toEqual(["Open", "WIP", "Pending"]);
});

test("older and newer names of a priority mean the same", () => {
    expect(
        ["Critical", "high", "Medium", "Normal", "Low", "Minimal", null, "?"].map(urgency)
    ).toEqual([5, 4, 3, 3, 2, 1, 0, 0]);
});

test("a finished parent or milestone finishes everything under it", () => {
    const rows = [
        row(1, { status: "Closed" }),
        row(2, { parentId: "1" }),
        row(3, { parentId: "2" }),
        row(4, { isMilestone: true, milestoneId: 9, status: "Rejected" }),
        row(5, { milestoneId: 9 }),
        row(6),
        row(7, { parentId: "6" }),
        // Its parent is not in the list.
        row(8, { parentId: "99" }),
    ];
    expect(ids(stillOpen(rows))).toEqual(["6", "7", "8"]);
});

test("two that name each other as parent do not loop", () => {
    const rows = [row(1, { parentId: "2" }), row(2, { parentId: "1" }), row(3, { parentId: "3" })];
    expect(ids(stillOpen(rows))).toEqual(["1", "2", "3"]);
    expect(topLevel(rows).rows.length).toBeGreaterThan(0);
});

test("the top level, with how many hang under each", () => {
    const rows = [
        row(1, { isMilestone: true, milestoneId: 9 }),
        row(2, { milestoneId: 9 }),
        row(3, { milestoneId: 9, parentId: "2" }),
        row(4),
    ];
    const { rows: top, under } = topLevel(rows);
    expect(ids(top)).toEqual(["1", "4"]);
    expect([...under]).toEqual([
        ["1", 1],
        ["2", 1],
    ]);
});

test("a status is called what the project calls it", () => {
    const name = (id: number, title: string, over: Partial<CustomStatus> = {}): CustomStatus => ({
        id,
        name: title,
        status: "Open",
        isDefault: false,
        isOff: false,
        ...over,
    });
    const names = [name(1, "To do", { isDefault: true }), name(2, "Ready")];
    expect(statusName(row(1), names)).toBe("To do");
    expect(statusName(row(1, { customStatus: 2 }), names)).toBe("Ready");
    // It was moved on without its old name being cleared.
    expect(statusName(row(1, { customStatus: 2, status: "WIP" }), names)).toBe("WIP");
    expect(statusName(row(1))).toBe("Open");

    const offered = (one: TaskRow, all?: CustomStatus[]) =>
        statusChoices(one, all).map((choice) => [choice.name, choice.status, choice.customStatus]);
    const ticked = (one: TaskRow, all?: CustomStatus[]) =>
        statusChoices(one, all).flatMap((choice) => (choice.current ? choice.name : []));
    const off = name(3, "Old", { isOff: true });
    const gone = name(4, "Deleted", { status: "Deleted" });
    const done = name(5, "Shipped", { status: "Closed", isDefault: true });
    expect(offered(row(1), [...names, off, gone, done])).toEqual([
        ["To do", "Open", 1],
        ["Ready", "Open", 2],
        ["Shipped", "Closed", 5],
    ]);
    expect(ticked(row(1), [...names, off])).toEqual(["To do"]);
    // It has the turned off one: that one is there, ticked, and all others too.
    expect(ticked(row(1, { customStatus: 3 }), [...names, off])).toEqual(["Old"]);
    expect(offered(row(1, { customStatus: 3 }), [...names, off])).toHaveLength(3);
    expect(offered(row(1)).map(([title]) => title)).toEqual([
        "Open",
        "WIP",
        "Blocked",
        "Pending",
        "Closed",
        "Rejected",
    ]);
    expect(ticked(row(1))).toEqual(["Open"]);
});

test("a filter and a search on the device", () => {
    const mine = row(1, {
        assignee: { userId: "me", name: "Mika" },
        title: "Ｏrder printer Paper",
    });
    expect(matches(mine, "mine", "me")).toBe(true);
    expect(matches(mine, "mine", "you")).toBe(false);
    expect(matches(mine, "WIP", "me")).toBe(false);
    expect(matches(row(2, { status: "Rejected" }), "Closed", "me")).toBe(true);
    expect(["paper order", "#ksk-1", "KSK", ""].map((query) => finds(mine, query))).toEqual([
        true,
        true,
        true,
        true,
    ]);
    expect(finds(mine, "paper red")).toBe(false);
});
