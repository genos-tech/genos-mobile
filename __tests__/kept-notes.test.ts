/** @jest-environment node */
/** The copies of notes on the device: with the app's own database code. */
import { createStore, migrate } from "@/features/offline/store";
import { type Api, ApiError } from "@shared/api";
import { createNoteCopies, KEEP_NOTES, loadNoteCopy, MOST_NOTES } from "@shared/kept-notes";
import type { NoteLists, NoteRow } from "@shared/notes";

import { nodeDatabase } from "./helpers/node-database";

const at = (minute: number) => Date.UTC(2026, 11, 1, 10, minute);

async function setup() {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const asked: string[] = [];
    /** By note id: what the server says instead of the note. */
    const says = new Map<string, ApiError>();
    const written = new Map<string, number>();
    const api = {
        get: async (path: string, query: { note_id: string }) => {
            asked.push(`${path.split("/")[4]}:${query.note_id}`);
            const error = says.get(query.note_id);
            if (error) throw error;
            return {
                title: ` Note ${query.note_id} `,
                body: [{ type: "paragraph", content: [{ type: "text", text: "Words" }] }],
                tsUpdated: new Date(written.get(query.note_id) ?? at(0)).toISOString(),
            };
        },
        // A copy is only read: there is nothing here that could write one back.
    } as unknown as Api;
    let now = 0;
    const copies = createNoteCopies({
        store,
        load: (kind, id) => loadNoteCopy(api, "t1", "u1", kind, id),
        now: () => ++now,
    });
    return { store, copies, asked, says, written };
}

const row = (id: number, minute = 0, over: Partial<NoteRow> = {}): NoteRow => ({
    id: String(id),
    kind: "personal",
    section: "mine",
    title: `Note ${id}`,
    folder: null,
    parent: null,
    place: "",
    at: at(minute),
    ...over,
});
const lists = (notes: NoteRow[], recent: NoteRow[] = []): NoteLists => ({
    notes,
    folders: [],
    recent,
});

test("the notes opened last, then changed last, are on the device before they are opened", async () => {
    const { copies, asked } = await setup();
    const notes = Array.from({ length: MOST_NOTES + 5 }, (_, i) => row(i + 1, i));
    await copies.ahead(lists(notes, [{ ...notes[0]!, at: at(59) }]), 1000);

    expect(asked).toHaveLength(MOST_NOTES);
    // The one opened last, then the ones changed last.
    expect(asked.slice(0, 3)).toEqual([
        "personal:1",
        `personal:${MOST_NOTES + 5}`,
        `personal:${MOST_NOTES + 4}`,
    ]);
    expect(await copies.read("personal", "1")).toEqual({
        title: "Note 1",
        body: [{ type: "paragraph", content: [{ type: "text", text: "Words" }] }],
        html: false,
        at: at(0),
    });
});

test("a copy is asked for again only when the note was changed after it", async () => {
    const { copies, asked, written } = await setup();
    await copies.ahead(lists([row(1), row(2, 0, { kind: "task" })]), 1000);
    asked.length = 0;

    await copies.ahead(lists([row(1), row(2, 0, { kind: "task" })]), 1000);
    expect(asked).toEqual([]);

    written.set("2", at(5));
    await copies.ahead(lists([row(1), row(2, 5, { kind: "task" })]), 1000);
    expect(asked).toEqual(["task:2"]);
    expect((await copies.read("task", "2"))!.at).toBe(at(5));
});

test.each([
    ["deleted", new ApiError("not-found", 404, true)],
    ["no longer this person's to read", new ApiError("forbidden", 403, true)],
])("the copy of a note that is %s leaves the device", async (_, error) => {
    const { copies, says } = await setup();
    await copies.refresh("chat", "7");
    expect(await copies.read("chat", "7")).not.toBeNull();

    says.set("7", error);
    expect(await copies.refresh("chat", "7")).toBe("gone");
    expect(await copies.read("chat", "7")).toBeNull();
});

test.each([
    ["no network", new ApiError("offline"), "offline"],
    ["a refusal that is not genos-api's", new ApiError("forbidden", 403, false), "failed"],
])("with %s the copy stays", async (_, error, answer) => {
    const { copies, says } = await setup();
    await copies.refresh("personal", "7");

    says.set("7", error);
    expect(await copies.refresh("personal", "7")).toBe(answer);
    expect(await copies.read("personal", "7")).not.toBeNull();
});

test("a note that is in no list any more leaves the device, other kept pages stay", async () => {
    const { store, copies } = await setup();
    await store.putTaskPage("task:5", 1, { task: {} });
    await copies.ahead(lists([row(1), row(2)]), 1000);

    await copies.ahead(lists([row(2)]), 1000);
    expect(await copies.read("personal", "1")).toBeNull();
    expect(await copies.read("personal", "2")).not.toBeNull();
    expect(await store.taskPage("task:5")).not.toBeNull();
});

test("after three in a row that did not come, the rest wait", async () => {
    const { copies, asked, says } = await setup();
    const notes = [1, 2, 3, 4, 5].map((id) => row(id, 10 - id));
    notes.forEach(({ id }) => says.set(id, new ApiError("offline")));
    await copies.ahead(lists(notes), 1000);
    expect(asked).toHaveLength(3);
});

test("a very long note is not kept, and no more than so many copies are", async () => {
    const { store, copies } = await setup();
    const long = createNoteCopies({
        store,
        load: async () => ({ title: "", body: ["x".repeat(400_000)], html: false, at: 0 }),
    });
    await copies.refresh("personal", "1");
    expect(await long.refresh("personal", "1")).toBe("kept");
    expect(await copies.read("personal", "1")).toBeNull();

    for (let id = 1; id <= KEEP_NOTES + 2; id++) await copies.refresh("personal", String(id));
    expect(await copies.read("personal", "1")).toBeNull();
    expect(await copies.read("personal", "3")).not.toBeNull();
});

test("an answer that comes after the sign-out is not kept", async () => {
    const { store } = await setup();
    let answer = () => {};
    const copies = createNoteCopies({
        store,
        load: () =>
            new Promise((done) => {
                answer = () => done({ title: "Late", body: [], html: false, at: 0 });
            }),
    });
    const running = copies.refresh("personal", "1");
    copies.stop();
    answer();
    await running;
    expect(await copies.read("personal", "1")).toBeNull();
});

test("a copy made after the lists were asked for stays, though they do not have it", async () => {
    const { copies } = await setup();
    await copies.refresh("personal", "1");
    await copies.refresh("personal", "2");
    // The test's clock: the first copy was kept at 1, the second at 2.
    await copies.ahead(lists([]), 2);
    expect(await copies.read("personal", "1")).toBeNull();
    expect(await copies.read("personal", "2")).not.toBeNull();
});

test("a very long note is asked for again only when it was changed", async () => {
    const { store } = await setup();
    const load = jest.fn(async () => ({
        title: "",
        body: ["x".repeat(400_000)],
        html: false,
        at: at(0),
    }));
    const copies = createNoteCopies({ store, load, now: () => 1 });
    await copies.ahead(lists([row(1)]), 1000);
    await copies.ahead(lists([row(1)]), 1000);
    expect(load).toHaveBeenCalledTimes(1);
    await copies.ahead(lists([row(1, 5)]), 1000);
    expect(load).toHaveBeenCalledTimes(2);
});

test("asked while one is under way, the note is asked for once more after it", async () => {
    const { store } = await setup();
    const answers: ((title: string) => void)[] = [];
    const copies = createNoteCopies({
        store,
        load: () =>
            new Promise((done) => {
                answers.push((title) => done({ title, body: [], html: false, at: 0 }));
            }),
    });
    const settle = () => new Promise((done) => setTimeout(done, 1));
    const first = copies.refresh("personal", "1");
    const after = copies.refresh("personal", "1");
    const also = copies.refresh("personal", "1");
    await settle();
    expect(answers).toHaveLength(1);
    answers[0]!("Before the edit");
    await first;
    await settle();
    expect(answers).toHaveLength(2);
    answers[1]!("After the edit");
    await Promise.all([after, also]);
    expect((await copies.read("personal", "1"))!.title).toBe("After the edit");
});
