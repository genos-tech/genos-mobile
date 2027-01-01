/** How a page of the web app looked, kept on the device (MIP-3847). */
import { createStore, migrate } from "@/features/offline/store";
import {
    createPagePictures,
    KEEP_PICTURES,
    MOST_PICTURE,
    OLDEST_PICTURE_MS,
    type PageLook,
    type PagePicture,
    pictureKey,
    readLook,
} from "@shared/page-pictures";
import { boardPage, dashboardPage, projectSetupPage, settingsPage } from "@shared/web-address";

import { nodeDatabase } from "./helpers/node-database";

const reader = { teamId: "team", language: "en" };
const picture = (png = "AAAA"): PagePicture => ({
    png,
    width: 393,
    height: 700,
    look: "light:1",
    title: "Board",
});

async function setUp() {
    const db = nodeDatabase();
    await migrate(db);
    const store = createStore(db);
    const clock = { now: 1_000_000 };
    const errors: unknown[] = [];
    const pictures = createPagePictures({
        store,
        now: () => clock.now,
        onError: (error) => errors.push(error),
    });
    return { store, clock, errors, pictures };
}

test("a page has its own picture: not that of another project, view, team or language", async () => {
    const { pictures } = await setUp();
    await pictures.keep(boardPage(1, reader), picture("board"));
    expect((await pictures.read(boardPage(1, reader)))?.png).toBe("board");
    for (const other of [
        boardPage(2, reader),
        boardPage(11, reader),
        projectSetupPage(1, reader),
        dashboardPage(reader),
        settingsPage(reader),
        boardPage(1, { ...reader, teamId: "other" }),
        boardPage(1, { ...reader, language: "ja" }),
    ]) {
        expect(await pictures.read(other)).toBeNull();
    }
});

test("the newest pictures stay, and an old one is not shown", async () => {
    const { pictures, clock } = await setUp();
    for (let id = 1; id <= KEEP_PICTURES + 1; id += 1) {
        clock.now += 1;
        await pictures.keep(boardPage(id, reader), picture());
    }
    expect(await pictures.read(boardPage(1, reader))).toBeNull();
    expect(await pictures.read(boardPage(2, reader))).not.toBeNull();
    clock.now += OLDEST_PICTURE_MS + 1;
    expect(await pictures.read(boardPage(KEEP_PICTURES + 1, reader))).toBeNull();
});

test("one that is too large is not kept", async () => {
    const { pictures } = await setUp();
    expect(await pictures.keep("/a", picture("A".repeat(MOST_PICTURE + 1)))).toBe(false);
    expect(await pictures.read("/a")).toBeNull();
});

test("a picture that comes after the sign-out is not written", async () => {
    const { pictures, store } = await setUp();
    pictures.stop();
    expect(await pictures.keep("/a", picture())).toBe(false);
    expect(await store.taskPage(pictureKey("/a"))).toBeNull();
});

test("what is on the device in another form is no picture, and trouble is none either", async () => {
    const { pictures, store, errors } = await setUp();
    await store.putTaskPage(pictureKey("/a"), 1_000_000, { png: 1 });
    expect(await pictures.read("/a")).toBeNull();
    const broken = createPagePictures({
        store: {
            taskPage: async () => Promise.reject(new Error("closed")),
            putTaskPage: async () => Promise.reject(new Error("closed")),
            removeTaskPage: async () => Promise.reject(new Error("closed")),
        },
        onError: (error) => errors.push(error),
    });
    expect(await broken.read("/a")).toBeNull();
    expect(await broken.keep("/a", picture())).toBe(false);
    await broken.remove("/a");
    expect(errors).toHaveLength(3);
});

test("with a project the person is no longer in, its pictures leave the device", async () => {
    const { pictures, store } = await setUp();
    const pages = [boardPage(1, reader), boardPage(12, reader), projectSetupPage(12, reader)];
    for (const page of [...pages, dashboardPage(reader)]) await pictures.keep(page, picture());
    await store.keepTaskPagesOf([1]);
    const left = await Promise.all(pages.map(async (page) => !!(await pictures.read(page))));
    expect(left).toEqual([true, false, false]);
    expect(await pictures.read(dashboardPage(reader))).not.toBeNull();
});

describe("what counts as how a page opens", () => {
    const look = (more: Partial<PageLook> = {}) =>
        JSON.stringify({ visit: "3", stands: "top", moved: false, ...more });

    test("the page of that visit, standing still while it is taken", () => {
        expect(readLook(look(), look(), 3, null)).toBe("top");
        expect(readLook(look(), look(), 3, "top")).toBe("top");
    });
    test("not one that was scrolled, that changed meanwhile or that is another page", () => {
        expect(readLook(look({ moved: true }), look({ moved: true }), 3, null)).toBeNull();
        expect(readLook(look(), look({ stands: "menu" }), 3, null)).toBeNull();
        expect(readLook(look(), look({ visit: "4" }), 3, null)).toBeNull();
        expect(readLook(look({ visit: "4" }), look({ visit: "4" }), 3, null)).toBeNull();
        expect(readLook(look({ visit: null }), look({ visit: null }), 3, null)).toBeNull();
    });
    test("not one on another tab, or with something open, as the person leaves", () => {
        const other = look({ stands: "other tab" });
        expect(readLook(other, other, 3, "top")).toBeNull();
    });
    test("not an answer in another form", () => {
        expect(readLook("{", "{", 3, null)).toBeNull();
        expect(readLook("null", "null", 3, null)).toBeNull();
    });
});
