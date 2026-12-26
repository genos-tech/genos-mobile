import { act, render, screen } from "@testing-library/react-native";
import { File } from "expo-file-system";

import { useDataState } from "@/features/data/data";
import { EmojiGlyph } from "@/features/emoji/glyph";
import { PickerScreen } from "@/features/emoji/picker-screen";
import { emojiFolder } from "@/platform/emoji-folder";
import { createEmojiPictures, type PicturesOptions } from "@shared/emoji-pictures";
import { createEmoji } from "@shared/emoji-store";
import type { Downloader } from "@shared/files";

jest.mock("expo-router", () => ({
    Color: {},
    Stack: { Screen: () => null },
    useRouter: () => ({ back: jest.fn() }),
}));
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn() }));

const BASE = "https://api.example.test";
const PATH = "team_emoji/global/1a-+1.gif";
/** As the server writes it in the catalog. */
const URL = `${BASE}/media/team_emoji/global/1a-%2B1.gif`;
const VERSION = "a".repeat(32);
const NEXT = "b".repeat(32);

const pack = (version: string, pictures: Record<string, unknown> = { [PATH]: "UklGRg==" }) =>
    JSON.stringify({ version, pictures });

/** A server that answers each request with the next of `answers`. */
function server(...answers: (string | number)[]) {
    const asked: { url: string; headers: Record<string, string> }[] = [];
    const download: Downloader = ({ url, headers, to }) => {
        asked.push({ url, headers });
        const answer = answers.shift() ?? 0;
        if (typeof answer === "string") new File(to).writeSync(answer);
        return {
            answer: Promise.resolve(
                typeof answer === "string"
                    ? { status: 200, problem: "" }
                    : { status: answer, problem: answer ? "" : "network" }
            ),
            cancel: () => {},
        };
    };
    return { asked, download };
}

function pictures(download: Downloader, more: Partial<PicturesOptions> = {}) {
    return createEmojiPictures({
        base: BASE,
        token: async (options) => (options?.refused ? "new" : "old"),
        download,
        folder: emojiFolder,
        load: async () => null,
        onError: (error) => {
            throw error;
        },
        ...more,
    });
}

beforeEach(() => {
    const index = new File(emojiFolder.uri("", "index.json"));
    if (index.exists) index.delete();
});

test("the pictures are fetched once, kept, and there again after a start", async () => {
    const { asked, download } = server(pack(VERSION));
    const first = pictures(download);
    await first.open();
    expect(first.ready()).toBe(false);
    await first.catalog([], VERSION);
    await first.catalog([], VERSION);

    expect(asked).toEqual([
        {
            url: `${BASE}/api/v2/team-emoji/default-pictures/`,
            headers: { Authorization: "Bearer old" },
        },
    ]);
    const uri = first.find(URL)!;
    expect(new File(uri).exists).toBe(true);
    expect(first.find(`${BASE}/media/team_emoji/other.png`)).toBeNull();
    expect(first.find("https://elsewhere.test/media/team_emoji/global/1a-%2B1.gif")).toBeNull();

    const again = pictures(server().download);
    await again.open();
    expect(again.find(URL)).toBe(uri);
});

test("a new version takes the place of the old one, which stays without an answer", async () => {
    const { asked, download } = server(pack(VERSION), 0, 500, pack(NEXT));
    const store = pictures(download);
    await store.catalog([], VERSION);
    const old = store.find(URL)!;
    // No connection, then an error of the server.
    await store.catalog([], NEXT);
    await store.catalog([], NEXT);
    expect(store.find(URL)).toBe(old);

    await store.catalog([], NEXT);
    expect(asked).toHaveLength(4);
    expect(store.find(URL)).not.toBe(old);
    expect(new File(old).exists).toBe(false);
});

test("a refused token is asked for again, and a server without the pictures is left alone", async () => {
    const { asked, download } = server(401, pack(VERSION));
    const store = pictures(download);
    await store.catalog([], null);
    expect(asked).toHaveLength(0);
    await store.catalog([], VERSION);
    expect(asked[1]!.headers).toEqual({ Authorization: "Bearer new" });
    expect(store.ready()).toBe(true);
});

test("only what reads as a picture is written, under a name of our own", async () => {
    const odd = { [PATH]: "UklGRg==", "../../x": "not base64!", "team_emoji/y": 3 };
    const store = pictures(server(pack(VERSION, odd)).download);
    await store.catalog([], VERSION);
    expect(store.find(URL)).toBe(emojiFolder.uri(VERSION, "0.webp"));

    const bad = pictures(server(pack("../../x")).download);
    await bad.catalog([], NEXT);
    expect(bad.ready()).toBe(false);
});

test("the team's own are fetched ahead one after another, the built-in ones are not", async () => {
    const loaded: string[] = [];
    let running = 0;
    const store = pictures(server().download, {
        load: async (url) => {
            expect(running++).toBe(0);
            await new Promise((done) => setTimeout(done, 1));
            loaded.push(url);
            running -= 1;
        },
    });
    await store.catalog(
        [
            { name: "one", url: "/media/one.png", builtIn: false },
            { name: "two", url: "/media/two.png", builtIn: true },
            { name: "three", url: "/media/three.png", builtIn: false },
        ],
        null
    );
    expect(loaded).toEqual(["/media/one.png", "/media/three.png"]);
});

async function screenData(kept: boolean) {
    const store = pictures(server(pack(VERSION)).download);
    if (kept) await store.catalog([], VERSION);
    const marks = new Map([
        ["emoji.team", JSON.stringify([{ name: "+1", url: URL, builtIn: true }])],
    ]);
    const emoji = createEmoji({
        store: { mark: async (key) => marks.get(key) ?? null, setMark: async () => {} },
        server: null,
    });
    await emoji.open();
    const load = jest.fn(async () => null);
    const none = { status: "none" };
    const files = {
        state: () => none,
        subscribe: () => () => {},
        load,
        leave: () => {},
    };
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { emoji, pictures: store, files },
    } as never);
    return { store, load };
}

const headers = () => screen.getAllByRole("header").map((header) => String(header.props.children));

test("with the pictures on the device the picker draws them and asks for none", async () => {
    const { load } = await screenData(true);
    await render(<PickerScreen />);
    expect(headers()[0]).toBe("Team emoji");
    expect(load).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "+1" })).toBeOnTheScreen();
});

test("without them the picker opens on the characters", async () => {
    await screenData(false);
    await render(<PickerScreen />);
    expect(headers()[0]).toBe("Smileys & People");
});

test("in a message the small picture stands there until the whole one has come", async () => {
    const { load } = await screenData(true);
    await render(<EmojiGlyph value=":+1:" size={16} />);
    await act(async () => {});
    expect(load).toHaveBeenCalledWith(URL, "+1.png", true, false);
});

test("a read catalog says which version the built-in pictures are", async () => {
    const onCatalog = jest.fn();
    const answers: unknown[] = [
        { teamEmoji: [], defaultPictures: VERSION },
        { teamEmoji: [] },
        { error: "no" },
    ];
    let now = 0;
    const emoji = createEmoji({
        store: { mark: async () => null, setMark: async () => {} },
        server: { team: async () => answers.shift(), settings: async () => ({}) },
        onCatalog,
        now: () => now,
    });
    for (let ask = 0; ask < 3; ask += 1) {
        await emoji.refresh();
        now += 60 * 60_000;
    }
    expect(onCatalog.mock.calls).toEqual([
        [[], VERSION],
        [[], null],
    ]);
});
