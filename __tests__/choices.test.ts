/** What is kept of where someone was and what they chose (`shared/choices.ts`). */
import { createStore, migrate } from "@/features/offline/store";
import {
    AWAY_MS,
    createChoices,
    MOST_OPEN,
    MOST_PROJECTS,
    NEW_CHOICES,
    openingTab,
    readChoices,
    withProjectFilter,
    withProjectView,
    withShowAll,
} from "@shared/choices";

import { nodeDatabase } from "./helpers/node-database";

/** The device's data of one team and person. */
async function device() {
    const db = nodeDatabase();
    await migrate(db);
    return createStore(db);
}

/** The app is ended and opened again. */
async function opened(store: Awaited<ReturnType<typeof device>>) {
    const choices = createChoices();
    await choices.open(store);
    return choices;
}

const CHOSEN = {
    tab: "tasks",
    seenAt: 1_000,
    part: "projects",
    chatFilter: "unread",
    inboxFilter: "unread",
    inboxKind: "assigned",
    myTasks: "Blocked",
    projectFilters: { p3: "Closed" },
    projectViews: { p3: { part: "milestones", closed: true } },
    todoTag: 7,
    todoOpen: { coming: true, done: false, earlier: true },
    project: 3,
    notes: { section: "team", folder: 12 },
    notesAll: { favorites: true, recent: false },
    showAll: ["notes:task:3"],
    taskDetails: true,
} as const;

test("what was chosen is there again, and nothing else is kept", async () => {
    const store = await device();
    const before = await opened(store);
    before.set(CHOSEN);
    const after = await opened(store);
    expect(after.get()).toEqual(CHOSEN);
    // Names and ids of the app's own: no field takes what someone typed.
    const kept = JSON.parse((await store.mark("choices"))!);
    expect(Object.keys(kept).sort()).toEqual(Object.keys(NEW_CHOICES).sort());
});

test("each team and person has their own, and nothing stays when one is left", async () => {
    const one = await device();
    const two = await device();
    const choices = createChoices();
    await choices.open(one);
    choices.set({ part: "mine", project: 3 });
    choices.close();
    expect(choices.get()).toBe(NEW_CHOICES);
    expect(choices.isReady()).toBe(false);
    // With no team open, nothing is written anywhere.
    choices.set({ part: "projects" });
    await choices.open(two);
    expect(choices.get()).toEqual(NEW_CHOICES);
    expect(await two.mark("choices")).toBeNull();
    expect(JSON.parse((await one.mark("choices"))!)).toMatchObject({ part: "mine" });
});

test("a team that is left while its choices are read stays left", async () => {
    const store = await device();
    (await opened(store)).set({ part: "mine" });
    const choices = createChoices();
    const reading = choices.open(store);
    choices.close();
    await reading;
    expect(choices.get()).toBe(NEW_CHOICES);
    expect(choices.isReady()).toBe(false);
});

test("data that cannot be read opens the app as a new one", async () => {
    const onError = jest.fn();
    const choices = createChoices(onError);
    await choices.open({
        mark: async () => {
            throw new Error("damaged");
        },
        setMark: async () => {},
    });
    expect(choices.get()).toEqual(NEW_CHOICES);
    expect(choices.isReady()).toBe(true);
    expect(onError).toHaveBeenCalled();
});

test("what means nothing any more is what a new device has", () => {
    expect(readChoices("not json")).toBe(NEW_CHOICES);
    expect(readChoices("[1]")).toBe(NEW_CHOICES);
    const kept = {
        tab: "home",
        seenAt: "yesterday",
        part: "mine",
        chatFilter: "gone",
        myTasks: "Deleted",
        projectFilters: { p3: "Open", p4: "gone" },
        projectViews: { p3: { part: "gone", closed: true }, p4: "sprint" },
        todoTag: -1,
        todoOpen: { done: true, coming: "yes" },
        project: 1.5,
        notes: { section: "nowhere", folder: 1 },
        notesAll: { favorites: true, recent: "yes" },
    };
    expect(readChoices(JSON.stringify(kept))).toEqual({
        ...NEW_CHOICES,
        part: "mine",
        projectFilters: { p3: "Open" },
        projectViews: { p3: { part: "tasks", closed: true } },
        todoOpen: { coming: false, done: true, earlier: false },
        notesAll: { favorites: true, recent: false },
    });
});

test("what the app kept before is taken over", async () => {
    const store = await device();
    await store.setMark("tasks.part", "projects");
    await store.setMark("capture.project", "4");
    expect((await opened(store)).get()).toEqual({ ...NEW_CHOICES, part: "projects", project: 4 });
});

test("after more than eight hours away the app opens on the Inbox", () => {
    const at = { ...NEW_CHOICES, tab: "notes" as const, seenAt: 5_000 };
    expect(openingTab(at, 5_000 + AWAY_MS)).toBe("notes");
    expect(openingTab(at, 5_001 + AWAY_MS)).toBe("inbox");
    // Never seen: a new device's.
    expect(openingTab(NEW_CHOICES, 5_000)).toBe("chats");
});

test("the filters of the projects set last are kept", () => {
    let filters = {};
    for (let id = 1; id <= MOST_PROJECTS; id++) {
        filters = withProjectFilter(filters, id, "Open");
    }
    // The first project's filter is changed again: it is now the one set last.
    filters = withProjectFilter(filters, 1, "WIP");
    filters = withProjectFilter(filters, MOST_PROJECTS + 1, "Open");
    expect(Object.keys(filters)).toHaveLength(MOST_PROJECTS);
    expect(filters).toHaveProperty("p1", "WIP");
    expect(filters).not.toHaveProperty("p2");
    // "All" is what an unknown project has: nothing to keep.
    expect(withProjectFilter(filters, 3, "all")).not.toHaveProperty("p3");
});

test("each project keeps its own view, and the first one is not kept", () => {
    let views = withProjectView({}, 1, { part: "milestones" });
    views = withProjectView(views, 2, { part: "sprint" });
    views = withProjectView(views, 1, { closed: true });
    expect(views).toEqual({
        p1: { part: "milestones", closed: true },
        p2: { part: "sprint", closed: false },
    });
    views = withProjectView(views, 2, { part: "tasks" });
    expect(Object.keys(views)).toEqual(["p1"]);
});

test("a section opened in full is closed by the same key, and the oldest go first", () => {
    expect(withShowAll(["a"], "b")).toEqual(["a", "b"]);
    expect(withShowAll(["a", "b"], "a")).toEqual(["b"]);
    const many = Array.from({ length: MOST_OPEN }, (_, index) => `${index}`);
    expect(withShowAll(many, "new")).toEqual([...many.slice(1), "new"]);
});
