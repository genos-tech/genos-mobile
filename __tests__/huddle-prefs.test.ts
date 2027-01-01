/** @jest-environment node */
import { createHuddleNotices } from "@shared/huddle-notices";
import { NEW_PREFS, readPrefs } from "@shared/huddle-prefs";

test("what was kept is read back, and what means nothing is as on a new phone", () => {
    const own = {
        ...NEW_PREFS,
        joinMicrophone: false,
        camera: "back",
        quality: "low",
        background: "blur",
    } as const;
    expect(readPrefs(JSON.stringify(own))).toEqual(own);
    for (const text of [undefined, null, "", "{", "[]", "7", '"x"', "null"]) {
        expect(readPrefs(text)).toEqual(NEW_PREFS);
    }
    expect(
        readPrefs(
            '{"quality":"huge","camera":3,"speaker":"no","background":"beach","joinCamera":true}'
        )
    ).toEqual({
        ...NEW_PREFS,
        joinCamera: true,
    });
});

describe("the notices", () => {
    const answer = (settings: object, more = {}) => ({
        master_enabled: true,
        enable_chats: true,
        category_settings: settings,
        ...more,
    });

    test("they are on until somebody turns them off", async () => {
        const notices = createHuddleNotices(null);
        expect(notices.get()).toBeNull();
        expect(notices.heard(answer({}))).toBe(true);
        expect(notices.get()).toEqual({ off: false, ring: true, start: true });
        notices.heard(answer({ huddle_ring: false }, { enable_chats: false }));
        expect(notices.get()).toEqual({ off: true, ring: false, start: true });
        // Not understood: what is known stays.
        expect(notices.heard({ category_settings: [] })).toBe(false);
        expect(notices.get()?.off).toBe(true);
    });

    test("two quick changes both reach the server, with what others set there", async () => {
        let kept: Record<string, unknown> = { "email:chats": true };
        const notices = createHuddleNotices({
            read: async () => answer(kept),
            write: async (settings) => void (kept = settings),
        });
        await notices.refresh();
        const both = Promise.all([notices.set("ring", false), notices.set("start", false)]);
        expect(notices.get()).toEqual({ off: false, ring: false, start: false });
        expect(await both).toEqual([true, true]);
        expect(kept).toEqual({ "email:chats": true, huddle_ring: false, huddle_start: false });
    });

    test("an answer from before a change does not take it back", async () => {
        let give = (_: unknown) => {};
        const notices = createHuddleNotices({
            read: () => new Promise((resolve) => (give = resolve)),
            write: async () => {},
        });
        notices.heard(answer({}));
        const asked = notices.refresh();
        const late = give;
        void notices.set("ring", false);
        late(answer({}));
        expect(await asked).toBe(true);
        expect(notices.get()?.ring).toBe(false);
    });

    test("nothing is written over settings that cannot be read", async () => {
        const write = jest.fn(async () => {});
        const notices = createHuddleNotices({ read: async () => ({}), write });
        notices.heard(answer({}));
        expect(await notices.set("ring", false)).toBe(false);
        expect(write).not.toHaveBeenCalled();
        expect(notices.get()?.ring).toBe(true);
    });
});
