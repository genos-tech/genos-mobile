/** The invented data that the pictures of the simulator check need, in the real store. */
import { render, screen } from "@testing-library/react-native";
import { Settings } from "react-native";

import {
    fillWithTestChats,
    fillWithTestFlags,
    fillWithTestInbox,
    fillWithTestNotes,
    fillWithTestTasks,
    fillWithTestTodos,
    goTestOffline,
} from "@/features/data/test-chats";
import { createStore, migrate } from "@/features/offline/store";
import { session } from "@/features/session/session";
import { testGrant } from "@/features/session/test-session";
import { WelcomeScreen } from "@/features/session/welcome-screen";
import { createChats } from "@shared/chats";
import { createFlags } from "@shared/flags";
import { createInbox } from "@shared/inbox";
import { createNotes, shelfOf } from "@shared/notes";
import { createTasks } from "@shared/tasks";
import { createTodos } from "@shared/todos";

import { nodeDatabase } from "./helpers/node-database";

// The device's preferences have no native side in a test.
jest.mock("react-native/Libraries/Settings/Settings", () => ({
    __esModule: true,
    default: { get: jest.fn(), set: jest.fn() },
}));
jest.mock("@/features/data/data", () => ({ useDataState: () => ({ status: "loading" }) }));
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return {
        keyStore: new MemoryStore(),
        installMark: { isFreshInstall: () => false, set: () => {} },
    };
});

const asked = (key?: string, value: unknown = "1") =>
    jest
        .mocked(Settings.get)
        .mockImplementation((name: string) => (name === key ? value : undefined));

const closing: (() => unknown)[] = [];
afterEach(() => {
    closing.splice(0).forEach((close) => close());
    delete process.env.EXPO_PUBLIC_SIMULATOR_CHECK;
});

async function filled() {
    const db = nodeDatabase();
    await migrate(db);
    closing.push(() => db.close());
    const store = createStore(db);
    await fillWithTestChats(store, "me");
    // Each start of the app fills it, also with what the last one left.
    await fillWithTestChats(store, "me");
    await fillWithTestFlags(store, "me");
    const chats = createChats({ store, api: null, userId: "me", teamId: "t" });
    const flags = createFlags({
        store,
        api: null,
        send: async () => null,
        connected: () => false,
        chats,
    });
    const inbox = createInbox({
        store,
        server: null,
        userId: "me",
        teamId: "t",
        onError: () => {},
    });
    await chats.open();
    await inbox.open();
    await flags.open();
    goTestOffline(chats, inbox);
    closing.push(chats.stop, inbox.stop, flags.stop);
    return { chats, inbox, flags, unsent: await store.unsent() };
}

test("one message of the open chat was refused", async () => {
    asked();
    const { chats, inbox, unsent } = await filled();
    expect(chats.get().chats).toHaveLength(8);
    expect(unsent).toMatchObject([{ failed: true }]);
    expect([chats.get().offline, inbox.get().offline]).toEqual([false, false]);
});

test("without a connection it says since when, and the message only waits", async () => {
    asked("genosTestOffline");
    const { chats, inbox, unsent } = await filled();
    expect(chats.get()).toMatchObject({ offline: true, asOf: expect.any(Number) });
    expect(inbox.get().offline).toBe(true);
    expect(unsent).toMatchObject([{ failed: false }]);
});

test.each([
    [undefined, 7],
    ["empty", 0],
])("the tasks of every picture are on the device, with the setting %s", async (value, count) => {
    asked("genosTestTasks", value);
    const db = nodeDatabase();
    await migrate(db);
    closing.push(() => db.close());
    const store = createStore(db);
    await fillWithTestTasks(store, "me");
    const tasks = createTasks({ store, server: null });
    closing.push(tasks.stop);
    const keys = ["mine", "projects", "project:1", "task:test-task-214"] as const;
    await Promise.all(keys.map(tasks.refresh));
    expect(keys.map((key) => tasks.get(key).status)).toEqual(keys.map(() => "ready"));
    expect(tasks.get("mine").value).toHaveLength(count);
});

test.each([
    [undefined, 12],
    ["empty", 0],
])("the to-dos of the pictures are on the device, with the setting %s", async (value, count) => {
    asked("genosTestTodos", value);
    const db = nodeDatabase();
    await migrate(db);
    closing.push(() => db.close());
    const store = createStore(db);
    await fillWithTestTodos(store);
    const todos = createTodos({ store, server: null, newId: () => "id", today: () => "" });
    closing.push(todos.stop);
    await todos.open();
    expect(todos.get()).toMatchObject({ status: "ready", tags: { length: count && 3 } });
    expect(todos.get().todos).toHaveLength(count);
});

test("a person can have no chats at all", async () => {
    asked("genosTestChats", "empty");
    const { chats } = await filled();
    expect(chats.get()).toMatchObject({ chats: [], status: "ready" });
});

test("every flagged message is there, and there can be none", async () => {
    asked();
    const { get } = (await filled()).flags;
    expect(get().open).toHaveLength(4);
    expect(get().open.filter((id) => !get().messages.has(id))).toEqual([]);
    expect([...get().reminders.keys()]).toEqual(["test-chat-2-2"]);
    asked("genosTestFlags", "empty");
    expect((await filled()).flags.get()).toMatchObject({ status: "ready", open: [] });
});

test.each([
    ["1", 3],
    [undefined, 0],
])("the teams to choose from are there with the check %s: %i", async (check, count) => {
    process.env.EXPO_PUBLIC_SIMULATOR_CHECK = check;
    asked();
    const { account, ...tokens } = testGrant();
    await session.start({ ...tokens, account: { ...account, teamId: null } });
    await render(<WelcomeScreen />);
    expect(await screen.findByText("Mika Lund")).toBeOnTheScreen();
    expect(screen.queryAllByText(/Kiosk Works|Lindholm|佐藤/)).toHaveLength(count);
});

test.each([
    ["/no-team", /Team ID or invitation link/],
    ["/no-team-starting", /Setting up your workspace/],
    ["/no-team-invited", /You were invited to a team/],
    ["/no-team-waiting", /Waiting for the owner to agree/],
])("a person in no team: %s", async (path, says) => {
    process.env.EXPO_PUBLIC_SIMULATOR_CHECK = "1";
    asked("genosTestPath", path);
    const { account, ...tokens } = testGrant();
    await session.start({ ...tokens, account: { ...account, teamId: null } });
    await render(<WelcomeScreen />);
    expect(await screen.findByText(says)).toBeOnTheScreen();
    // Who has to choose can delete the account here; not while a workspace is being made.
    expect(screen.queryAllByRole("button", { name: "Delete account" })).toHaveLength(
        path === "/no-team-starting" ? 0 : 1
    );
});

test("the notes of every picture are on the device", async () => {
    const database = nodeDatabase();
    await migrate(database);
    const store = createStore(database);
    asked();
    await fillWithTestNotes(store);
    const notes = createNotes({ store, load: null });
    closing.push(notes.stop);
    await notes.refresh();
    const { value } = notes.get();
    expect(value!.recent.length).toBeGreaterThan(5);
    expect(shelfOf(value!, "mine", 2).notes.map(({ depth }) => depth)).toEqual([0, 1, 1]);
    expect(shelfOf(value!, "team", null).folders).toHaveLength(1);
    expect(await store.taskPage("note:personal:test-note-1")).not.toBeNull();

    asked("genosTestNotes", "empty");
    await fillWithTestNotes(store);
    const none = createNotes({ store, load: null });
    closing.push(none.stop);
    await none.refresh();
    expect(none.get().value).toEqual({ notes: [], folders: [], recent: [] });
});

test.each([
    [undefined, 2],
    ["words", 0],
])(
    "the first question of the inbox, with the setting %s, has %s choices",
    async (value, count) => {
        asked("genosTestInbox", value);
        const db = nodeDatabase();
        await migrate(db);
        closing.push(() => db.close());
        const store = createStore(db);
        await fillWithTestInbox(store, "me");
        const inbox = createInbox({
            store,
            server: null,
            userId: "me",
            teamId: "t",
            onError: () => {},
        });
        await inbox.open();
        closing.push(inbox.stop);
        const state = inbox.get();
        expect(state.status === "ready" && state.requests[0]!.entry).toMatchObject({
            kind: "question",
            options: { length: count },
        });
    }
);
