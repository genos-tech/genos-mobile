import { router } from "expo-router";
import { act, renderRouter, screen } from "expo-router/testing-library";
import { Linking } from "react-native";

import { session } from "@/features/session/session";
import { testGrant } from "@/features/session/test-session";
import { descriptionPage, notePage } from "@shared/web-address";
import { isAllowedAddress, pageUrl } from "@shared/web-part";

import { clearBars } from "./helpers/bars";

const mockView = { props: {} as Record<string, any> };

jest.mock("react-native-webview", () => ({
    WebView: (props: Record<string, any>) => {
        mockView.props = props;
        return null;
    },
}));
jest.mock("@/platform/database", () => ({
    openDatabase: async () => ({
        run: async () => {},
        all: async () => [],
        transaction: async () => {},
        close: async () => {},
    }),
    removeDatabase: async () => {},
}));
jest.mock("@/platform/key-store", () => {
    const { MemoryStore } = jest.requireActual("./helpers/fake-session");
    return {
        keyStore: new MemoryStore(),
        installMark: { isFreshInstall: () => false, set: () => {} },
    };
});

const app = "./src/app";
const { teamId } = testGrant().account;
const say = (message: object) =>
    act(async () =>
        mockView.props.onMessage({
            nativeEvent: {
                data: JSON.stringify(message),
                url: "https://genosai.dev/workspace/notes/my/9",
            },
        })
    );

beforeEach(async () => {
    mockView.props = {};
    await session.start(testGrant());
});
afterEach(() => jest.restoreAllMocks());

const reader = { teamId: "t 1&x=2", language: "ja" };

test.each([
    [notePage("personal", "9", reader), "/app/workspace/notes/my/9"],
    [notePage("task", "9", reader), "/app/workspace/notes/task/project/0/task/0/note/9"],
    [notePage("chat", "9", reader), "/app/workspace/notes/chat/pm/0/thread/0/note/9"],
    [descriptionPage(1, "57", reader), "/app/workspace/tasks/project/1/task/57"],
])("%s", (page, path) => {
    const more = path.includes("tasks") ? "&view=description" : "";
    expect(page).toBe(`${path}?team=t%201%26x%3D2&lang=ja${more}`);
    expect(isAllowedAddress(pageUrl(page), { kind: "page", path: page })).toBe(true);
});

test("a link to a note opens it in the editor, for the person's team", async () => {
    await renderRouter(app, { initialUrl: "/note/9?kind=task" });
    expect(mockView.props.source.uri).toBe(
        `https://genosai.dev${notePage("task", "9", { teamId: teamId!, language: "en" })}`
    );
    expect(clearBars()).toMatchObject({ "": false });
    // Something moves until the page says that it is there.
    const waiting = screen.getAllByLabelText("Loading").length;
    await say({ type: "ready" });
    // The list of notes below it still waits for its answer.
    expect(screen.queryAllByLabelText("Loading")).toHaveLength(waiting - 1);
});

test("a kind of note that does not exist opens no page", async () => {
    await renderRouter(app, { initialUrl: "/" });
    await act(async () => router.push("/note/9?kind=other"));
    expect(screen.getByText("Not found")).toBeOnTheScreen();
    expect(mockView.props.source).toBeUndefined();
});

test("a link in a note opens a screen of the app, and other sites outside it", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await renderRouter(app, { initialUrl: "/" });
    await act(async () => router.push("/note/9?kind=personal"));
    await say({ type: "open-link", url: "javascript:alert(1)" });
    await say({ type: "open-link", url: "https://other.example/a" });
    expect(open.mock.calls).toEqual([["https://other.example/a"]]);
    expect(screen).toHavePathname("/note/9");
    await say({ type: "open-link", url: "https://genosai.dev/workspace/tasks/project/1/task/57" });
    expect(screen).toHavePathname("/task/57");
});

test("a note that closes itself leads back", async () => {
    await renderRouter(app, { initialUrl: "/" });
    await act(async () => router.push("/note/9?kind=personal"));
    await say({ type: "close" });
    expect(screen).toHavePathname("/");
});
