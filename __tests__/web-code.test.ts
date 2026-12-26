/** The web app's code, kept on the phone across app starts (MIP-3847). */
import { createHash } from "node:crypto";
import { Directory, File, Paths } from "expo-file-system";

import { keepCode, storedCode } from "@/platform/web-code";

import { codeLine, inMessages, readCodeLine, readHashes } from "@shared/web-code";
import { GENOS_WEB_HOST } from "@shared/links";
import { parseFromWeb } from "@shared/web-part";

import config from "../app.config";

jest.mock("expo-crypto", () => {
    const { createHash: create } = jest.requireActual("node:crypto");
    return {
        CryptoDigestAlgorithm: { SHA256: "sha256" },
        digest: async (_: string, data: Uint8Array) =>
            new Uint8Array(create("sha256").update(data).digest()).buffer,
    };
});

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

/** What genosai.dev has, by path. */
let site: Record<string, string>;
/** What it says its code files are. */
let listed: Record<string, string>;
const asked: { path: string; init: RequestInit }[] = [];

const release = (files: Record<string, string>) => {
    site = { ...files };
    listed = Object.fromEntries(Object.entries(files).map(([path, text]) => [path, sha(text)]));
};

const fetched = () => asked.map((one) => one.path).filter((path) => path !== "/build-hashes.json");
const names = async () => (await storedCode()).map(([path]) => path);
const stored = () => new File(new Directory(Paths.cache, "web-code"), "code.jsonl");

beforeEach(() => {
    asked.length = 0;
    release({ "/assets/a-1.js": "a();", "/assets/b-1.css": "b{}" });
    global.fetch = jest.fn(async (url: string, init: RequestInit) => {
        const address = new URL(url);
        expect(address.origin).toBe("https://genosai.dev");
        asked.push({ path: address.pathname, init });
        const text =
            address.pathname === "/build-hashes.json"
                ? JSON.stringify({ build: "x", files: listed })
                : site[address.pathname];
        return { ok: text !== undefined, status: 200, text: async () => text! } as Response;
    }) as typeof fetch;
    const folder = new Directory(Paths.cache, "web-code");
    if (folder.exists) folder.delete();
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test("keeps the named files of the release, asked for with nothing of the person", async () => {
    // No cookie, no token, and no other address by way of a redirect.
    await keepCode(["/assets/a-1.js", "/assets/b-1.css"]);
    expect(await storedCode()).toEqual([
        ["/assets/a-1.js", sha("a();"), "a();"],
        ["/assets/b-1.css", sha("b{}"), "b{}"],
    ]);
    for (const { init } of asked) {
        expect(init).toEqual({
            credentials: "omit",
            redirect: "error",
            signal: expect.any(AbortSignal),
        });
    }
});

test("takes nothing on the page's word: only what the build lists is fetched", async () => {
    site["/assets/own.js"] = "not listed";
    site["/api/v2/me"] = "a person";
    await keepCode(["/assets/own.js", "/api/v2/me", "/assets/../api/v2/me", "/assets/a-1.js"]);
    expect(fetched()).toEqual(["/assets/a-1.js"]);
    expect(await names()).toEqual(["/assets/a-1.js"]);
});

test("a list cannot put anything else there, however it names it", () => {
    const hashes = readHashes({
        files: {
            "/assets/a-1.js": sha("a"),
            "/api/v2/me": sha("b"),
            "/assets/x/y.js": sha("c"),
            "/assets/page.html": sha("d"),
            "/assets/short.js": "00",
        },
    });
    expect([...hashes!.keys()]).toEqual(["/assets/a-1.js"]);
    expect(readHashes({})).toBeNull();
    expect(readHashes(null)).toBeNull();
});

test("a file that is not what the list says, or does not come, is left out", async () => {
    site["/assets/a-1.js"] = "a(); // changed on the way";
    delete site["/assets/b-1.css"];
    await keepCode(["/assets/a-1.js", "/assets/b-1.css"]);
    expect(await names()).toEqual([]);
});

test("after a release only new files are fetched, and the old release's are gone", async () => {
    await keepCode(["/assets/a-1.js", "/assets/b-1.css"]);
    asked.length = 0;
    release({ "/assets/a-2.js": "a2();", "/assets/b-1.css": "b{}" });
    await keepCode(["/assets/a-1.js", "/assets/a-2.js", "/assets/b-1.css"]);
    expect(fetched()).toEqual(["/assets/a-2.js"]);
    expect(await names()).toEqual(["/assets/a-2.js", "/assets/b-1.css"]);
});

test("with every named file here, nothing is asked for and nothing is written", async () => {
    await keepCode(["/assets/a-1.js"]);
    asked.length = 0;
    const write = jest.spyOn(File.prototype, "writeSync");
    await keepCode(["/assets/a-1.js"]);
    expect(asked).toEqual([]);
    expect(write).not.toHaveBeenCalled();
});

test("there is a limit to what is kept", async () => {
    const half = "x".repeat(20_000_000);
    release({ "/assets/a-1.js": half, "/assets/b-1.js": half });
    await keepCode(["/assets/a-1.js", "/assets/b-1.js"]);
    expect(await names()).toEqual(["/assets/a-1.js"]);
});

test("a stored file that was cut short gives up only the line that is broken", async () => {
    await keepCode(["/assets/a-1.js", "/assets/b-1.css"]);
    const text = await stored().text();
    stored().writeSync(text.slice(0, -5));
    expect(await names()).toEqual(["/assets/a-1.js"]);
    expect(readCodeLine(codeLine(["/assets/a.js", sha("a"), "a"]).slice(0, 20))).toBeNull();
    expect(readCodeLine(JSON.stringify(["/etc/passwd.js", sha("a"), "a"]))).toBeNull();
});

test("no list of hashes: what is kept stays", async () => {
    await keepCode(["/assets/a-1.js"]);
    global.fetch = jest.fn(async () => {
        throw new Error("offline");
    }) as typeof fetch;
    await keepCode(["/assets/b-1.css"]);
    expect(await names()).toEqual(["/assets/a-1.js"]);
});

test("is handed over in messages of a size the view takes", () => {
    const file = (name: string, size: number): [string, string, string] => [
        `/assets/${name}.js`,
        sha(name),
        "x".repeat(size),
    ];
    const sizes = inMessages([
        file("a", 600_000),
        file("b", 300_000),
        file("c", 300_000),
        file("d", 2_000_000),
    ]).map((message) => message.length);
    expect(sizes).toEqual([2, 1, 1]);
    expect(inMessages([])).toEqual([]);
});

describe("what the page may say of it", () => {
    const say = (words: object) => parseFromWeb(JSON.stringify(words));

    test("asks for the code, and names the files it has", () => {
        expect(say({ type: "code-wanted" })).toEqual({ type: "code-wanted" });
        const paths = Array.from({ length: 400 }, (_, i) => `/assets/chunk-name-${i}.js`);
        expect(say({ type: "code-list", paths })).toEqual({ type: "code-list", paths });
    });

    test("only names of code files are taken from the list", () => {
        expect(
            say({ type: "code-list", paths: ["/assets/a.js", "https://example.com/a.js", 3] })
        ).toEqual({ type: "code-list", paths: ["/assets/a.js"] });
        expect(say({ type: "code-list", paths: "/assets/a.js" })).toBeNull();
    });

    test("another message is no longer for being a list", () => {
        expect(say({ type: "ready", more: "x".repeat(5_000) })).toBeNull();
        expect(say({ type: "code-list", paths: [], more: "x".repeat(70_000) })).toBeNull();
    });
});

test("the web views keep to genosai.dev, which is what lets the web app's worker run", () => {
    expect(config.ios?.infoPlist?.WKAppBoundDomains).toEqual([GENOS_WEB_HOST]);
});
