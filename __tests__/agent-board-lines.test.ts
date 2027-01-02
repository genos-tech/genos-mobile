/** An Agent work line starts with what happened: the same examples as the web's tests of MIP-4370
 *  and MIP-4402. */
import type { Api } from "@shared/api";
import { createAgentBoard } from "@shared/agent-board";

const AT = "2027-01-02T10:00:00+00:00";
const comment = (text: string, over: object = {}) => ({
    kind: "comment",
    text,
    at: AT,
    app: "claude",
    name: null,
    ...over,
});
const status = (value: string, over: object = {}) => ({
    kind: "status",
    status: value,
    at: AT,
    app: null,
    name: "Mia",
    ...over,
});
const byMia = { app: null, name: "Mia" };
const bySam = { app: null, name: "Sam Lee" };

/** The lines of one task, as the screen gets them. */
async function lines(...updates: object[]): Promise<string[]> {
    const agents = createAgentBoard({
        store: { mark: async () => null, setMark: async () => {} },
        api: {
            get: (async (path: string) =>
                path.startsWith("/api/v2/agent/")
                    ? { connected: true, active: { items: [{ task_id: 1, updates }] } }
                    : {}) as Api["get"],
        } as Api,
        teamId: "t",
    });
    await agents.refresh();
    return agents.get().board!.active.rows[0]!.updates.map((update) => update.value);
}

describe("the status code at the start of a line", () => {
    it("is dropped from what the person's app posted", async () => {
        expect(await lines(comment("Status: Closed → WIP: the fix did not hold"))).toEqual([
            "the fix did not hold",
        ]);
    });

    it("is dropped for a colleague's app when it came with that status change", async () => {
        expect(
            await lines(comment("Status: Open → Closed: shipped", byMia), status("Closed"))
        ).toEqual(["shipped", "Closed"]);
    });

    it("stays when the status change was another one", async () => {
        const text = "Status: Open → Closed: typed by hand";
        const hourLater = { at: "2027-01-02T11:00:00+00:00" };
        for (const other of [
            status("WIP"),
            status("Closed", { name: "Sam Lee" }),
            status("Closed", hourLater),
        ]) {
            expect((await lines(comment(text, byMia), other))[0]).toBe(text);
        }
        // Two times that cannot be read are not the same write.
        const unread = { at: "" };
        expect(
            (await lines(comment(text, { ...byMia, ...unread }), status("Closed", unread)))[0]
        ).toBe(text);
    });

    it("leaves a plain status line with no reason", async () => {
        expect(await lines(status("WIP"))).toEqual(["WIP"]);
    });

    it.each([
        "Status: still waiting on legal",
        "Status: Open → Closed: typed by hand",
        "Status: green → red: the build",
    ])("keeps %s as a person typed it", async (text) => {
        expect(await lines(comment(text, byMia))).toEqual([text]);
    });

    it("keeps other words of the app that begin with Status", async () => {
        expect(await lines(comment("Status: all good"))).toEqual(["Status: all good"]);
    });
});

// The forms genos-api `record_answer` writes, as the board flattens them to one line.
describe("the line of a recorded answer", () => {
    it.each([
        ["Answer to comment #1 from Sam Lee (Genos): Close seven", "Close seven"],
        ["Answer to comment #4821 from Sam Lee: Close seven", "Close seven"],
        ["Answer to comment #1 from a member (task comment): yes", "yes"],
        ["Answer to comment #1 from Sam Lee (Slack (phone)): yes", "yes"],
        ["Answer to comment #1 from Sam (design) Lee (Genos): yes", "yes"],
        // A choice with words of the person's own under it: both stay.
        [
            "Answer to comment #1 from Sam Lee (Genos): March Only after the 15th",
            "March Only after the 15th",
        ],
        // Only the start goes: colons and brackets in the answer stay.
        ["Answer to comment #1 from Sam Lee (chat): Both (a): yes", "Both (a): yes"],
        ["Answer to comment #1 from Sam Lee (Genos): 二つ残してください", "二つ残してください"],
    ])("shows the answer of %s", async (stored, shown) => {
        expect(await lines(comment(stored, bySam))).toEqual([shown]);
    });

    it("does so for the person's app and for a colleague's, who records another's answer", async () => {
        const stored = "Answer to comment #1 from Alex (chat): yes";
        expect(await lines(comment(stored))).toEqual(["yes"]);
        expect(await lines(comment(stored, bySam))).toEqual(["yes"]);
    });

    it("counts a name as the server does, an emoji as one character", async () => {
        const stored = `Answer to comment #1 from ${"😀".repeat(50)}: yes`;
        expect(await lines(comment(stored, bySam))).toEqual(["yes"]);
    });

    it("keeps the end of a line the server cut", async () => {
        const stored = `Answer to comment #1 from ${"n".repeat(50)} (${"w".repeat(60)}): Close se…`;
        expect(await lines(comment(stored, bySam))).toEqual(["Close se…"]);
    });

    it.each([
        "Answer to the client by Friday: send both",
        "Answer to comment #1: yes",
        "Answer to comment #1 from Sam Lee (Genos):",
        "The answer to comment #1 from Sam Lee: yes",
    ])("keeps %s", async (text) => {
        expect(await lines(comment(text, bySam))).toEqual([text]);
    });
});
