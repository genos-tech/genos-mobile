/** The whole app, ended and opened again: where the person is brought, and what wins over that. */
import { router } from "expo-router";
import { act, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { AppState, type AppStateStatus } from "react-native";

import { choices } from "@/features/choices/choices";
import { SETTLE_MS } from "@/features/navigation/kept-place";
import { createStore, migrate } from "@/features/offline/store";
import { session } from "@/features/session/session";
import { testGrant } from "@/features/session/test-session";
import { openDatabase } from "@/platform/database";
import { AWAY_MS, type Choices, NEW_CHOICES } from "@shared/choices";

jest.mock("expo-router", () => ({
    ...jest.requireActual("expo-router"),
    Link: jest.requireActual("./helpers/link").Link,
}));
jest.mock("expo-sqlite", () => jest.requireActual("./helpers/fake-sqlite"));
jest.mock("expo-crypto", () => ({
    getRandomBytes: (length: number) => new Uint8Array(length),
    randomUUID: () => jest.requireActual("node:crypto").randomUUID(),
}));
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return {
        keyStore: new MemoryStore(),
        installMark: { isFreshInstall: () => false, set: () => {} },
    };
});
/** Whether a tapped notification started the app or brought it back. */
let mockTap = false;
jest.mock("@/platform/push", () => ({
    ...jest.requireActual("@/platform/push"),
    tapWaits: () => mockTap,
}));

const listeners = new Set<(state: AppStateStatus) => void>();
beforeEach(async () => {
    mockTap = false;
    listeners.clear();
    jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
        listeners.add(listener as (state: AppStateStatus) => void);
        return { remove: () => void listeners.delete(listener as never) };
    });
    await session.start(testGrant());
});
afterEach(() => act(async () => session.signOut()));

/** What the app left on the device when it was last ended. */
async function left(kept: Partial<Choices>, notes?: object) {
    const database = await openDatabase(null);
    await migrate(database);
    const store = createStore(database);
    const all = { ...NEW_CHOICES, seenAt: Date.now() - 60_000, ...kept };
    await store.setMark("choices", JSON.stringify(all));
    if (notes) await store.setMark("notes", JSON.stringify({ at: Date.now(), value: notes }));
    await database.close();
}

async function start(initialUrl = "/") {
    await renderRouter("./src/app", { initialUrl });
    await act(async () => jest.advanceTimersByTimeAsync(0));
}
const say = (state: AppStateStatus) =>
    act(async () => [...listeners].forEach((listener) => listener(state)));
const later = (ms: number) => act(async () => jest.setSystemTime(Date.now() + ms));

test("the app opens on the tab it was left on", async () => {
    await left({ tab: "tasks" });
    await start();
    expect(screen).toHavePathname("/tasks");
});

test("the tab that is looked at is the one kept", async () => {
    await left({});
    await start();
    await act(async () => router.navigate("/notes"));
    expect(choices.get().tab).toBe("notes");
});

test("after a long time away it opens on the Inbox instead", async () => {
    await left({ tab: "tasks", seenAt: Date.now() - AWAY_MS - 60_000 });
    await start();
    expect(screen).toHavePathname("/inbox");
});

test("back after a short time, nothing moves; after a long one, the Inbox is there", async () => {
    await left({ tab: "tasks" });
    await start();
    for (const [away, path] of [
        [60_000, "/tasks"],
        [AWAY_MS + 60_000, "/inbox"],
    ] as const) {
        await say("inactive");
        await say("background");
        await later(away);
        // On the way back the system says it is in the background once more.
        await say("background");
        await say("active");
        await act(async () => jest.advanceTimersByTimeAsync(SETTLE_MS));
        expect(screen).toHavePathname(path);
    }
});

test("back after a long time by a notification, it is not overruled", async () => {
    await left({ tab: "tasks" });
    await start();
    await say("background");
    await later(AWAY_MS + 60_000);
    await say("active");
    mockTap = true;
    await act(async () => jest.advanceTimersByTimeAsync(SETTLE_MS));
    expect(screen).toHavePathname("/tasks");
});

const FOLDER = { id: 77, section: "mine", name: "Trips", parent: null };

test("the notes are where they were left, a folder included", async () => {
    await left(
        { tab: "notes", notes: { section: "mine", folder: 77 } },
        { notes: [], folders: [FOLDER], recent: [] }
    );
    await start();
    await waitFor(() => expect(screen).toHavePathname("/notes/mine"));
    expect(screen).toHaveSearchParams({ section: "mine", folder: "77", kept: "1" });
    expect(choices.get().notes).toEqual({ section: "mine", folder: 77 });
    await act(async () => router.back());
    expect(screen).toHavePathname("/notes");
    expect(choices.get().notes).toBeNull();
});

test("a folder that is gone is left without a word", async () => {
    await left(
        { tab: "notes", notes: { section: "mine", folder: 77 } },
        { notes: [], folders: [], recent: [] }
    );
    await start();
    await waitFor(() => expect(screen).toHavePathname("/notes"));
    // It was opened, found gone and left: nothing is kept of it.
    await waitFor(() => expect(choices.get().notes).toBeNull());
});

test("signing out leaves nothing of it, also not for the next sign-in", async () => {
    await left({ tab: "tasks", part: "mine", project: 3 });
    await start();
    expect(choices.get()).toMatchObject({ part: "mine", project: 3 });
    await act(async () => session.signOut());
    expect(choices.get()).toBe(NEW_CHOICES);
    await act(async () => session.start(testGrant()));
    await act(async () => jest.advanceTimersByTimeAsync(0));
    expect(choices.get()).toMatchObject({ part: "todo", project: null });
});

// The last ones: that something arrived is remembered while the app runs, here the whole file.
test("a link wins over the tab and over the Inbox", async () => {
    await left({ tab: "tasks", seenAt: Date.now() - AWAY_MS - 60_000 });
    await start("/chat/abc-1");
    expect(screen).toHavePathname("/chat/abc-1");
});

test("a tapped notification wins too", async () => {
    mockTap = true;
    await left({ tab: "tasks", seenAt: Date.now() - AWAY_MS - 60_000 });
    await start();
    expect(screen).toHavePathname("/");
});

test("a link to the notes themselves leaves no folder to come back to", async () => {
    await left(
        { tab: "notes", notes: { section: "mine", folder: 77 } },
        { notes: [], folders: [FOLDER], recent: [] }
    );
    await start("/notes");
    expect(screen).toHavePathname("/notes");
    expect(choices.get().notes).toBeNull();
});
