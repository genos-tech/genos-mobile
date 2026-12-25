import { router } from "expo-router";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { Linking } from "react-native";

import { checkAccount } from "@/features/session/check-account";
import { session } from "@/features/session/session";
import { testGrant } from "@/features/session/test-session";
import {
    boardPage,
    dashboardPage,
    descriptionPage,
    notePage,
    projectPage,
    settingsPage,
} from "@shared/web-address";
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

jest.mock("@/features/session/check-account", () => ({ checkAccount: jest.fn(async () => {}) }));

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
    [notePage("personal", "9", reader), "/app/workspace/notes/my/9", null],
    [notePage("task", "9", reader), "/app/workspace/notes/task/project/0/task/0/note/9", null],
    [notePage("chat", "9", reader), "/app/workspace/notes/chat/pm/0/thread/0/note/9", null],
    [descriptionPage(1, "57", reader), "/app/workspace/tasks/project/1/task/57", "description"],
    [settingsPage(reader), "/app/workspace/settings", null],
    [dashboardPage(reader), "/app/workspace/tasks", "today"],
    [boardPage(3, reader), "/app/workspace/tasks/project/3", "board"],
    [projectPage(3, reader), "/app/workspace/tasks/project/3", null],
])("%s", (page, path, view) => {
    const more = view ? `&view=${view}` : "";
    expect(page).toBe(`${path}?team=t%201%26x%3D2&lang=ja&bar=1${more}`);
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

test.each([
    ["/dashboard", dashboardPage, ""],
    ["/project/3/board", (who: typeof reader) => boardPage(3, who), "Board"],
    ["/project/3/manage", (who: typeof reader) => projectPage(3, who), ""],
    ["/settings", settingsPage, ""],
] as const)("%s is a page of the web app, and leads back", async (path, page, title) => {
    await renderRouter(app, { initialUrl: "/" });
    await act(async () => router.push(path));
    expect(mockView.props.source.uri).toBe(
        `https://genosai.dev${page({ teamId: teamId!, language: "en" })}`
    );
    // The page starts below the bar and not behind it.
    expect(clearBars()).toMatchObject({ [title]: false });
    await say({ type: "close" });
    expect(screen).toHavePathname("/");
});

test("the settings are behind the account", async () => {
    await renderRouter(app, { initialUrl: "/" });
    await act(async () => router.push("/account"));
    await act(async () => fireEvent.press(screen.getByRole("button", { name: "Settings" })));
    expect(screen).toHavePathname("/settings");
});

test("the settings open on the tab a link names, and go away for another screen", async () => {
    await renderRouter(app, { initialUrl: "/" });
    await act(async () => router.push("/dashboard"));
    await say({
        type: "open-link",
        url: "https://genosai.dev/workspace/settings?tab=developer",
    });
    expect(screen).toHavePathname("/settings");
    expect(mockView.props.source.uri).toBe(
        `https://genosai.dev${settingsPage({ teamId: teamId!, language: "en" }, "developer")}`
    );
    await act(async () => router.back());
    await act(async () => router.push("/account"));
    await act(async () => router.push("/settings"));
    await say({ type: "open-link", url: "https://genosai.dev/workspace/tasks/project/1/task/57" });
    expect(screen).toHavePathname("/task/57");
    await act(async () => router.back());
    expect(screen).not.toHavePathname("/settings");
    expect(screen).not.toHavePathname("/account");
});

test("who left a team or deleted the account in the settings leaves them, and the app asks", async () => {
    await renderRouter(app, { initialUrl: "/" });
    await act(async () => router.push("/settings"));
    await say({ type: "account-changed" });
    expect(checkAccount).toHaveBeenCalledTimes(1);
    expect(screen).toHavePathname("/");
});

test("a note that closes itself leads back", async () => {
    await renderRouter(app, { initialUrl: "/" });
    await act(async () => router.push("/note/9?kind=personal"));
    await say({ type: "close" });
    expect(screen).toHavePathname("/");
});

test("the description of a task has its own screen below the bar, and leads back", async () => {
    await renderRouter(app, { initialUrl: "/" });
    await act(async () => router.push("/task/57/description?projectId=1"));
    expect(mockView.props.source.uri).toBe(
        `https://genosai.dev${descriptionPage(1, "57", { teamId: teamId!, language: "en" })}`
    );
    expect(clearBars()).toMatchObject({ Description: false });
    await say({ type: "close" });
    expect(screen).toHavePathname("/");
});

test.each(["", "?projectId=x", "?projectId=0"])(
    "a description with no real project opens no page (%s)",
    async (query) => {
        await renderRouter(app, { initialUrl: "/" });
        await act(async () => router.push(`/task/57/description${query}`));
        expect(screen.getByText("Not found")).toBeOnTheScreen();
        expect(mockView.props.source).toBeUndefined();
    }
);
