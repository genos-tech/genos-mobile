import { createDecisions, joinRows, toDecisionPage } from "@shared/decisions";

const answer = {
    items: [
        {
            noteType: "task",
            noteId: 12,
            title: "Print on 80 mm",
            why: "We already buy it",
            date: "2027-01-02T10:00:00Z",
            decidedBy: { kind: "ai", app: "claude" },
            projectName: "Kiosk launch",
            replacedBy: null,
        },
        {
            noteType: "personal",
            noteId: 7,
            title: "Open on Friday",
            why: "",
            date: "2027-01-01T10:00:00Z",
            decidedBy: { kind: "person", userId: "ben", name: "Ben" },
            projectName: null,
            replacedBy: { noteId: 12 },
        },
    ],
    nextOffset: 50,
};

const kept = () => {
    const pages = new Map<string, { at: number; value: unknown }>();
    return {
        taskPage: async (key: string) => pages.get(key) ?? null,
        putTaskPage: async (key: string, at: number, value: unknown) =>
            pages.set(key, { at, value }),
    };
};
const options = { teamId: "t", now: () => 1, onError: () => {} };

test("who decided, why, and whether it was changed since", () => {
    expect(toDecisionPage(answer)).toMatchObject({
        rows: [
            { noteId: "12", kind: "task", by: { app: "claude" }, replaced: false },
            { noteId: "7", kind: "personal", by: { name: "Ben" }, replaced: true },
        ],
        next: 50,
    });
    expect(() => toDecisionPage("<html>")).toThrow();
});

test("the first page stays on the device; all of them are asked for, not only people's", async () => {
    const store = kept();
    const get = jest.fn(async () => answer as never);
    const decisions = createDecisions({ ...options, store, api: { get } });
    await decisions.read();
    expect(get).toHaveBeenCalledWith("/api/v2/note/decisions/", {
        team_id: "t",
        view: "all",
        offset: "0",
    });
    const offline = createDecisions({ ...options, store, api: null });
    expect((await offline.kept())!.rows).toHaveLength(2);
    expect((await offline.read()).rows).toHaveLength(2);
});

test("a row that moved to the next page is not shown twice", () => {
    const { rows } = toDecisionPage(answer);
    expect(joinRows(rows, rows)).toEqual(rows);
    expect(joinRows(rows.slice(0, 1), rows)).toHaveLength(rows.length);
});
