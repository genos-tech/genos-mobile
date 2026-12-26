/** What must not go by the device's copy is asked for now, or not at all. */
import { createNotes, type NoteLists } from "@shared/notes";

const lists = (name: string): NoteLists => ({
    notes: [],
    folders: [{ id: 1, section: "mine", name, parent: null }],
    recent: [],
});
const store = { mark: async () => null, setMark: async () => {} };

test("it asks again after a request on its way, and an older answer does not count", async () => {
    let first = (_: NoteLists) => {};
    const load = jest
        .fn<Promise<NoteLists>, []>()
        .mockReturnValueOnce(new Promise((done) => (first = done)))
        .mockResolvedValueOnce(lists("new"))
        .mockRejectedValueOnce(new Error("no connection"));
    const notes = createNotes({ store, load, now: () => 1 });
    void notes.refresh();
    const asked = notes.anew();
    await new Promise((done) => setTimeout(done, 0));
    first(lists("old"));
    expect((await asked)?.folders[0]?.name).toBe("new");
    expect(await notes.anew()).toBeNull();
});
