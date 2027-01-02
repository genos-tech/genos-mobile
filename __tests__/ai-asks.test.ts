/** "Ask your AI app" from a task comment (MIP-4337). */
import { AI_APP, AI_APP_ID, askActions, localAiName, readAsks } from "@shared/ai-asks";
import { compose } from "@shared/compose";
import { matchPeople } from "@shared/mentions";

const row = { ask_id: 1, comment_id: 9, mine: true, state: "seen", seen_app: "other" };

test("reads what the server says, and nothing from one without the part", () => {
    const got = readAsks({ supported: true, asks: [row, { ask_id: 2 }, null] });
    expect(got.asks).toHaveLength(1);
    expect(got.asks[0]).toMatchObject({ id: 1, commentId: 9, state: "seen", seenApp: null });
    expect(readAsks({})).toEqual({ supported: false, asks: [] });
    expect(readAsks({ supported: false, asks: [] }).supported).toBe(false);
});

test("only the asker can act, by where it stands", () => {
    const ask = readAsks({ supported: true, asks: [row] }).asks[0]!;
    expect(askActions(ask)).toEqual(["done", "cancel"]);
    expect(askActions({ ...ask, state: "waiting" })).toEqual(["cancel"]);
    expect(askActions({ ...ask, state: "done" })).toEqual(["again"]);
    expect(askActions({ ...ask, state: "closed" })).toEqual([]);
    expect(askActions({ ...ask, mine: false })).toEqual([]);
});

test('"AI app" stands first, and is saved the same in every language', () => {
    const local = { userId: AI_APP_ID, name: "AIアプリ" };
    const aiko = { userId: "u1", name: "Aiko" };
    expect(matchPeople([aiko, local], "")[0]).toBe(local);
    expect(matchPeople([aiko, local], "ai")[0]).toBe(local);
    const body = compose("@AIアプリ check this", [local])!.body;
    expect(JSON.stringify(body)).toContain(`"userName":"${AI_APP.name}"`);
    expect(JSON.stringify(localAiName(body, "AIアプリ"))).toContain("AIアプリ");
});
