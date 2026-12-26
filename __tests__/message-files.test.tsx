/** Pictures and files inside a message: what is drawn, and what a tap does. */
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as FileSystem from "expo-file-system";
import { writeFileSync } from "node:fs";
import { AccessibilityInfo, Alert, Linking, Share } from "react-native";

import { MessageRow } from "@/features/chat/message-row";
import { type DataState, useDataState } from "@/features/data/data";
import { frameOf } from "@/features/files/media";
import { stopOpening } from "@/features/files/use-files";
import type { Times } from "@/i18n/time";
import { messageFiles } from "@/platform/file-folder";
import { createFiles, type Downloader, type Files } from "@shared/files";
import type { Message } from "@shared/messages";

const device = jest.mocked(FileSystem.File) as unknown as {
    shown: { uri: string; title?: string }[];
    previews: boolean;
};

jest.mock("expo-router", () => ({
    Link: jest.requireActual("./helpers/link").Link,
    Color: {},
    router: { push: jest.fn() },
}));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn() }));

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000002c4000001bc", "hex");
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 15))));

type Said = { status?: number; content?: Buffer | string; problem?: string; variant?: string };
let answers: Record<string, Said>;
let files: Files;
let asked: string[];
let slow: Promise<unknown>;
const download: Downloader = ({ url, to }) => {
    asked.push(url);
    const name = url.split("/").pop()!;
    const { status = 0, content, problem = "", variant } = answers[name] ?? {};
    if (content !== undefined) writeFileSync(new URL(to), content);
    return { answer: slow.then(() => ({ status, problem, variant })), cancel: () => {} };
};

beforeEach(() => {
    messageFiles.clear();
    answers = {};
    asked = [];
    slow = Promise.resolve();
    device.shown = [];
    device.previews = true;
    files = createFiles({
        base: "https://api.example.test",
        token: async () => "token",
        download,
        folder: messageFiles,
        keyOf: async (url) => Buffer.from(url).toString("hex").padEnd(64, "0").slice(-64),
    });
    const state = { status: "ready", data: { files, outgoing: null } } as unknown as DataState;
    jest.mocked(useDataState).mockReturnValue(state);
});

const row = (...body: unknown[]) => {
    const item: Message = {
        id: "m1",
        channelId: "c1",
        seq: 1,
        isThreadReply: false,
        sender: { userId: "ben", userName: "Ben Okafor" },
        body,
        tsSent: "2026-12-01T10:00:00.000Z",
        tsUpdated: "2026-12-01T10:00:00.000Z",
        deletedAt: null,
    };
    const times = { clock: () => "10:00" } as unknown as Times;
    return (
        <MessageRow
            item={item}
            me={{ userId: "me", name: "Mika" }}
            times={times}
            day={null}
            isNew={false}
            offline={false}
        />
    );
};
const media = (type: string, url: string, name = "") => ({ type, props: { url, name } });
const drawn = (type: string) => screen.container.queryAll((one) => one.type === type);
const pictures = () => drawn("Image");

test("a picture is drawn from the device in its own shape, and opens in the viewer", async () => {
    answers["a.png?w=800"] = { status: 200, content: PNG };
    await render(row(media("image", "/media/a.png#size=708x444", "two\u202e versions.png")));
    await settle();
    expect(pictures()[0]!.props.source.uri).toMatch(/^file:.+\/Genos%20photo\.png$/);
    expect(frameOf({ width: 708, height: 444 })).toEqual({ width: 236, height: 148 });
    await fireEvent.press(pictures()[0]!);
    await settle();
    expect(device.shown).toEqual([
        { uri: pictures()[0]!.props.source.uri, title: "two versions.png" },
    ]);
    expect(asked).toHaveLength(1);
});

test("frames: small pictures stay small, long ones end, tiny ones can be tapped", () => {
    expect(frameOf({ width: 100, height: 60 })).toEqual({ width: 100, height: 60 });
    expect(frameOf({ width: 3024, height: 4032 })).toEqual({ width: 210, height: 280 });
    expect(frameOf({ width: 100, height: 9000 })).toEqual({ width: 44, height: 280 });
    expect(frameOf({ width: 1, height: 1 })).toEqual({ width: 44, height: 44 });
});

test("a file is fetched only when it is tapped, and VoiceOver can open it", async () => {
    answers["f.pdf"] = { status: 200, content: "%PDF-1.7" };
    await render(row(media("file", "/media/f.pdf", "hours.pdf")));
    await settle();
    expect(asked).toEqual([]);
    const message = screen.getByLabelText("Ben Okafor, 10:00. File hours.pdf");
    expect(message.props.accessibilityActions).toContainEqual({
        name: "open-0",
        label: "Open hours.pdf",
    });
    await fireEvent(message, "accessibilityAction", { nativeEvent: { actionName: "open-0" } });
    await settle();
    expect(device.shown).toEqual([
        { uri: expect.stringMatching(/Genos%20file\.pdf$/), title: "hours.pdf" },
    ]);
});

test("a web page is never shown in the app, whatever it is called", async () => {
    const page = "<html><script>alert(1)</script></html>";
    answers["p.html"] = answers["p.pdf"] = answers["p.png?w=800"] = { status: 200, content: page };
    const share = jest.spyOn(Share, "share").mockResolvedValue({
        action: "sharedAction",
        activityType: undefined,
    });
    await render(
        row(
            media("file", "/media/p.html", "page.html"),
            media("file", "/media/p.pdf", "bill.pdf"),
            media("image", "/media/p.png", "photo.png")
        )
    );
    await settle();
    expect(pictures()).toHaveLength(0);
    for (const name of ["page.html", "bill.pdf", "photo.png"]) {
        await fireEvent.press(screen.getByText(name));
        await settle();
    }
    expect(device.shown).toEqual([]);
    expect(share).toHaveBeenCalledTimes(3);
    expect(share.mock.calls[0]![0]).toEqual({
        url: expect.stringMatching(/^file:.+\/Genos%20file\.html$/),
    });
});

test("what the system cannot show is handed on; when that fails too, it is said", async () => {
    answers["f.pdf"] = { status: 200, content: "%PDF-1.7" };
    device.previews = false;
    jest.spyOn(Share, "share").mockRejectedValue(new Error("no"));
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await render(row(media("file", "/media/f.pdf", "hours.pdf")));
    await fireEvent.press(screen.getByText("hours.pdf"));
    await settle();
    expect(alert).toHaveBeenCalledWith("Couldn’t open the file", "Try again in a moment.");
});

test("a picture that did not load says why, and a tap tries again", async () => {
    answers["a.png?w=800"] = { status: 500 };
    let answer = () => {};
    slow = new Promise<void>((done) => (answer = done));
    const said = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation();
    await render(row(media("image", "/media/a.png", "a.png")));
    expect(drawn("ActivityIndicator")).toHaveLength(1);
    answer();
    await settle();
    // A tap asks for the picture itself.
    answers["a.png"] = { status: 500 };
    await fireEvent.press(screen.getByText("Couldn’t load it. Tap to try again"));
    await settle();
    expect(asked).toHaveLength(2);
    expect(said).toHaveBeenCalledWith("Couldn’t load it. Tap to try again");
    answers["a.png"] = { status: 404 };
    await fireEvent.press(screen.getByText("a.png"));
    await settle();
    expect(screen.getByText("No longer available")).toBeOnTheScreen();
});

test("offline: it says so and loads by itself when the connection is back", async () => {
    answers["a.png?w=800"] = { problem: "network" };
    await render(row(media("image", "/media/a.png", "a.png")));
    await settle();
    expect(screen.getByText("No connection. Tap to try again")).toBeOnTheScreen();
    answers["a.png?w=800"] = { status: 200, content: PNG };
    await act(async () => files.onConnected());
    await settle();
    expect(pictures()).toHaveLength(1);
});

test("a picture the system cannot draw becomes a card", async () => {
    answers["a.png?w=800"] = { status: 200, content: PNG };
    await render(row(media("image", "/media/a.png", "a.png")));
    await settle();
    await fireEvent(pictures()[0]!, "error");
    expect(pictures()).toHaveLength(0);
    expect(screen.getByText("a.png")).toBeOnTheScreen();
});

test("a picture kept elsewhere is not loaded: a tap opens the browser", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await render(row(media("image", "https://pictures.example/a.png", "a.png")));
    await settle();
    expect(asked).toEqual([]);
    await fireEvent.press(screen.getByText("a.png"));
    expect(open).toHaveBeenCalledWith("https://pictures.example/a.png");
});

test("only the last file that was tapped opens", async () => {
    answers["1.pdf"] = answers["2.pdf"] = { status: 200, content: "%PDF-1.7" };
    await render(
        row(media("file", "/media/1.pdf", "1.pdf"), media("file", "/media/2.pdf", "2.pdf"))
    );
    const [first, second] = [screen.getByText("1.pdf"), screen.getByText("2.pdf")];
    let arrive = () => {};
    slow = new Promise<void>((done) => (arrive = done));
    await fireEvent.press(first);
    await fireEvent.press(second);
    arrive();
    await settle();
    expect(device.shown.map(({ title }) => title)).toEqual(["2.pdf"]);
});

test("one that is still loading does not open over the next screen", async () => {
    answers["1.pdf"] = { status: 200, content: "%PDF-1.7" };
    let arrive = () => {};
    slow = new Promise<void>((done) => (arrive = done));
    await render(row(media("file", "/media/1.pdf", "1.pdf")));
    await fireEvent.press(screen.getByText("1.pdf"));
    stopOpening();
    arrive();
    await settle();
    expect(device.shown).toEqual([]);
});

test("a picture that the system deleted loads again by itself", async () => {
    answers["a.png?w=800"] = { status: 200, content: PNG };
    await render(row(media("image", "/media/a.png", "a.png")));
    await settle();
    messageFiles.clear();
    await fireEvent(pictures()[0]!, "error");
    await settle();
    expect(pictures()).toHaveLength(1);
    expect(asked).toHaveLength(2);
});

const SMALL = Buffer.from("89504e470d0a1a0a0000000d494844520000032000000258", "hex");
const shownUri = () => pictures()[0]!.props.source.uri as string;

async function copyInChat() {
    answers["a.png?w=800"] = { status: 200, content: SMALL, variant: "w800" };
    await render(row(media("image", "/media/a.png#size=1600x1200", "a.png")));
    await settle();
    expect(asked).toEqual(["https://api.example.test/media/a.png?w=800"]);
}

test("a chat draws the smaller copy, and a tap opens the whole picture", async () => {
    await copyInChat();
    const small = shownUri();
    answers["a.png"] = { status: 200, content: PNG };
    let arrive = () => {};
    slow = new Promise<void>((done) => (arrive = done));
    await fireEvent.press(pictures()[0]!);
    await settle();
    // On its way: the picture stays, with a sign of it.
    expect(shownUri()).toBe(small);
    expect(drawn("ActivityIndicator")).toHaveLength(1);
    arrive();
    await settle();
    expect(drawn("ActivityIndicator")).toHaveLength(0);
    expect(asked[1]).toBe("https://api.example.test/media/a.png");
    expect(device.shown).toHaveLength(1);
    expect(device.shown[0]!.uri).not.toBe(small);
    expect(shownUri()).toBe(small);
});

test("a whole picture that cannot be fetched is said on the picture, which stays", async () => {
    await copyInChat();
    answers["a.png"] = { problem: "network" };
    await fireEvent.press(pictures()[0]!);
    await settle();
    expect(pictures()).toHaveLength(1);
    expect(screen.getByText("No connection. Tap to try again")).toBeOnTheScreen();
    answers["a.png"] = { status: 200, content: PNG };
    await fireEvent.press(pictures()[0]!);
    await settle();
    expect(screen.queryByText("No connection. Tap to try again")).toBeNull();
    expect(device.shown).toHaveLength(1);
});

test("a picture too large to load by itself shows how it is coming after a tap", async () => {
    answers["a.png?w=800"] = { problem: "too-large" };
    await render(row(media("image", "/media/a.png", "a.png")));
    await settle();
    answers["a.png"] = { status: 200, content: PNG };
    let arrive = () => {};
    slow = new Promise<void>((done) => (arrive = done));
    await fireEvent.press(screen.getByText("Large file. Tap to load it"));
    await settle();
    expect(drawn("ActivityIndicator")).toHaveLength(1);
    arrive();
    await settle();
    expect(pictures()).toHaveLength(1);
    expect(device.shown).toHaveLength(1);
});

test("on a thin picture a sign stands for the words", async () => {
    answers["a.png?w=800"] = { status: 200, content: SMALL, variant: "w800" };
    await render(row(media("image", "/media/a.png#size=900x9000", "a.png")));
    await settle();
    answers["a.png"] = { problem: "network" };
    await fireEvent.press(pictures()[0]!);
    await settle();
    expect(pictures()).toHaveLength(1);
    expect(screen.queryByText("No connection. Tap to try again")).toBeNull();
    expect(screen.getByLabelText("No connection. Tap to try again")).toBeOnTheScreen();
});

test("an earlier failure does not stand in for a copy that is loading again", async () => {
    await copyInChat();
    answers["a.png"] = { status: 500 };
    await fireEvent.press(pictures()[0]!);
    await settle();
    slow = new Promise<void>(() => {});
    messageFiles.clear();
    await fireEvent(pictures()[0]!, "error");
    await settle();
    expect(drawn("ActivityIndicator")).toHaveLength(1);
    expect(screen.queryByText("Couldn’t load it. Tap to try again")).toBeNull();
    expect(screen.queryByText("a.png")).toBeNull();
});
