import { act, render, screen } from "@testing-library/react-native";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

import { Avatar } from "@/components/avatar";
import { Choices } from "@/features/chat/choices";
import { MessageRow } from "@/features/chat/message-row";
import type { Times } from "@/i18n/time";
import { messageFiles } from "@/platform/file-folder";
import type { Api } from "@shared/api";
import { createFiles, type Downloader } from "@shared/files";
import type { Message } from "@shared/messages";
import { createProfilePictures, type ProfilePicturesStore } from "@shared/profile-pictures";

const mockData: { profilePictures?: unknown; files?: unknown; chats?: unknown } = {};
jest.mock("@/features/data/data", () => ({
    useDataState: () => ({ status: "ready", data: mockData }),
}));

const mockKeepFace = jest.fn();
jest.mock("@/platform/push-faces", () => ({
    keepFace: (...args: unknown[]) => mockKeepFace(...args),
}));

const BASE = "https://api.example.test";
const PNG = Buffer.from("89504e470d0a1a0a0000000d494844520000000400000003", "hex");
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 10))));

function keeping(kept = new Map<string, string>()): ProfilePicturesStore & { kept: typeof kept } {
    return {
        kept,
        mark: async (key) => kept.get(key) ?? null,
        setMark: async (key, value) => void kept.set(key, value),
    };
}

const page = (members: (object | null)[], next?: string) => ({
    data: { members },
    has_more: !!next,
    next_cursor: next ?? null,
});

function server(...pages: unknown[]) {
    const get = jest.fn(async () => {
        const answer = pages.shift();
        if (answer instanceof Error) throw answer;
        return answer;
    });
    return { api: { get } as unknown as Api, get };
}

test("whose picture is where comes in pages, and is kept for the next start", async () => {
    const store = keeping();
    const { api, get } = server(
        page([{ userId: "a", avatarImgPath: "user_profiles/a/1.png" }], "2"),
        page([{ userId: "b", avatarImgPath: "" }, { userId: "c", avatarImgPath: null }, null])
    );
    const pictures = createProfilePictures({ store, api, teamId: "t1" });
    await pictures.open();
    await pictures.refresh();

    expect(get.mock.calls).toHaveLength(2);
    expect(pictures.of("a")).toBe("user_profiles/a/1.png");
    expect(pictures.of("b")).toBe("");
    expect(pictures.of("nobody")).toBeNull();

    const next = createProfilePictures({ store, api: null, teamId: "t1" });
    await next.open();
    expect(next.of("a")).toBe("user_profiles/a/1.png");
});

test("it is asked again after half an hour, and after a failure", async () => {
    let at = 0;
    const store = keeping();
    const one = page([{ userId: "a", avatarImgPath: "user_profiles/a/1.png" }]);
    const { api, get } = server(one, new Error("no network"), page([]));
    const onError = jest.fn();
    const pictures = createProfilePictures({ store, api, teamId: "t1", now: () => at, onError });

    await pictures.refresh();
    await pictures.refresh();
    expect(get).toHaveBeenCalledTimes(1);

    at = 31 * 60 * 1000;
    await pictures.refresh();
    expect(onError).toHaveBeenCalledTimes(1);
    // What was there stays.
    expect(pictures.of("a")).toBe("user_profiles/a/1.png");

    await pictures.refresh();
    expect(get).toHaveBeenCalledTimes(3);
    expect(pictures.of("a")).toBeNull();
});

test("an answer that comes after sign-out is not kept", async () => {
    const store = keeping();
    const { api } = server(page([{ userId: "a", avatarImgPath: "user_profiles/a/1.png" }]));
    const pictures = createProfilePictures({ store, api, teamId: "t1" });
    const refreshing = pictures.refresh();
    pictures.stop();
    await refreshing;
    expect(store.kept.size).toBe(0);
});

/** A real file store, whose server answers each download with a small picture. */
function files(status = 200) {
    const asked: { url: string; headers: Record<string, string> }[] = [];
    const download: Downloader = ({ url, headers, to }) => {
        asked.push({ url, headers });
        if (status === 200) writeFileSync(new URL(to), PNG);
        return { answer: Promise.resolve({ status, problem: "" }), cancel: () => {} };
    };
    mockData.files = createFiles({
        base: BASE,
        token: async () => "t",
        download,
        folder: messageFiles,
        keyOf: async (url) => createHash("sha256").update(url).digest("hex"),
    });
    return asked;
}

async function listOf(...people: [string, string][]) {
    const pictures = createProfilePictures({
        store: keeping(
            new Map([
                [
                    "team:people",
                    JSON.stringify(people.map(([userId, picture]) => ({ userId, picture }))),
                ],
            ])
        ),
        api: null,
        teamId: "t1",
    });
    await pictures.open();
    mockData.profilePictures = pictures;
}

beforeEach(() => {
    messageFiles.clear();
    mockData.profilePictures = mockData.files = mockData.chats = undefined;
});

// The avatar is nothing that is read aloud: the name next to it is.
const picture = () => screen.queryByTestId("picture", { includeHiddenElements: true });
const letter = (text: string) => screen.queryByText(text, { includeHiddenElements: true });

test("a person's picture is fetched from our server and drawn over the letter", async () => {
    const asked = files();
    await listOf(["ben", "user_profiles/ben/2.png?v=5"]);
    await render(<Avatar name="Ben" size={40} userId="ben" />);
    await settle();

    expect(asked).toEqual([
        {
            url: `${BASE}/media/user_profiles/ben/2.png`,
            headers: { Authorization: "Bearer t" },
        },
    ]);
    expect(picture()).toBeTruthy();
    expect(letter("B")).toBeTruthy();
});

test("a person's picture that is shown is kept for their notifications", async () => {
    mockKeepFace.mockClear();
    files();
    await listOf(["ben", "user_profiles/ben/2.png"]);
    await render(<Avatar name="Ben" size={40} userId="ben" />);
    await settle();
    expect(mockKeepFace.mock.calls).toEqual([["ben", expect.stringMatching(/^file:/)]]);
});

test("a picture of no person is not kept", async () => {
    mockKeepFace.mockClear();
    files();
    await listOf();
    await render(<Avatar name="Design" kind="group" size={40} path="user_profiles/g/1.png" />);
    await settle();
    expect(picture()).toBeTruthy();
    expect(mockKeepFace).not.toHaveBeenCalled();
});

test("without a picture the letter stays and nothing is fetched", async () => {
    const asked = files();
    await listOf();
    await render(<Avatar name="Ben" size={40} userId="ben" />);
    await settle();
    expect(asked).toEqual([]);
    expect(picture()).toBeNull();
    expect(letter("B")).toBeTruthy();
});

test("the team's list wins over the address that an old message has", async () => {
    const asked = files();
    await listOf(["ben", "user_profiles/ben/new.png"]);
    await render(<Avatar name="Ben" size={40} userId="ben" path="user_profiles/ben/old.png" />);
    await settle();
    expect(asked.map((one) => one.url)).toEqual([`${BASE}/media/user_profiles/ben/new.png`]);
});

test("a picture that was taken away is not brought back by an old message", async () => {
    const asked = files();
    await listOf(["ben", ""]);
    await render(<Avatar name="Ben" size={40} userId="ben" path="user_profiles/ben/old.png" />);
    await settle();
    expect(asked).toEqual([]);
    expect(picture()).toBeNull();
});

test("a message shows the picture of who wrote it", async () => {
    const asked = files();
    await listOf();
    const message = {
        id: "m1",
        channelId: "c1",
        seq: 1,
        sender: { userId: "ben", userName: "Ben", avatarImgPath: "user_profiles/ben/1.png" },
        body: [],
        bodyText: "Hello",
        tsSent: "2026-03-04T10:00:00Z",
        tsUpdated: "2026-03-04T10:00:00Z",
        deletedAt: null,
    };
    await render(
        <MessageRow
            item={message as unknown as Message}
            me={{ userId: "me", name: "Mika" }}
            times={{ clock: () => "10:00" } as unknown as Times}
            day={null}
            isNew={false}
            offline={false}
        />
    );
    await settle();
    expect(asked.map((one) => one.url)).toEqual([`${BASE}/media/user_profiles/ben/1.png`]);
    expect(picture()).toBeTruthy();
});

test("who can be named after an @ is shown with their picture", async () => {
    files();
    await listOf(["ben", "user_profiles/ben/2.png"]);
    const person = { userId: "ben", name: "Ben" };
    await render(
        <Choices choices={[{ kind: "person", person, outside: false }]} onPick={() => {}} />
    );
    await settle();
    expect(picture()).toBeTruthy();
});

test("an address elsewhere is not fetched, and a picture that is gone leaves the letter", async () => {
    let asked = files();
    await render(<Avatar name="Ben" size={40} path="https://elsewhere.example/media/a.png" />);
    await settle();
    expect(asked).toEqual([]);

    asked = files(404);
    await render(<Avatar name="Ana" size={40} path="user_profiles/ana/1.png" />);
    await settle();
    expect(asked).toHaveLength(1);
    expect(picture()).toBeNull();
});

test("a project's picture is the one of its chat", async () => {
    const asked = files();
    const list = {
        chats: [
            { kind: 2, projectId: 7, profileImageUrl: "channel_profiles/x.png" },
            { kind: 3, projectId: 7, profileImageUrl: "project_profiles/7/1.png" },
        ],
    };
    mockData.chats = { get: () => list, subscribe: () => () => {} };
    await render(<Avatar name="Kiosk" size={40} kind="project" projectId={7} />);
    await settle();
    expect(asked.map((one) => one.url)).toEqual([`${BASE}/media/project_profiles/7/1.png`]);
    expect(picture()).toBeTruthy();
});
