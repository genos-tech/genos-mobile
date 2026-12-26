/** The top bar of a screen that shows a page of the web app: the page says what it holds. */
import { fireEvent, render, screen } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import { act } from "react";

import { GenosPage } from "@/features/web/genos-page";
import { keptView } from "@/features/web/kept-view";
import { session } from "@/features/session/session";
import { parseFromWeb } from "@shared/web-part";

import { title } from "./helpers/task-bars";

jest.mock("@/features/data/data", () => ({ useDataState: () => ({ status: "starting" }) }));

const mockView = { injected: [] as string[], props: {} as Record<string, any> };

jest.mock("react-native-webview", () => {
    const { useImperativeHandle } = jest.requireActual("react");
    return {
        WebView: ({ ref, ...props }: Record<string, any>) => {
            mockView.props = props;
            useImperativeHandle(ref, () => ({
                injectJavaScript: (code: string) => void mockView.injected.push(code),
            }));
            return null;
        },
    };
});
jest.mock("expo-router", () => {
    const { bars: make } = jest.requireActual("./helpers/task-bars");
    return {
        Stack: make(),
        useRouter: () => ({}),
        useNavigation: () => ({ addListener: () => () => {} }),
        useFocusEffect: () => {},
    };
});
jest.mock("@/features/data/data", () => ({ useDataState: () => ({ status: "failed" }) }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock("@/features/files/use-files", () => ({ useOpenFile: () => jest.fn() }));
jest.mock("@/features/session/session", () => ({
    session: { accessToken: jest.fn() },
    useSessionState: () => ({ status: "signed-in", account: { teamId: "team" } }),
}));
jest.mock("@/features/session/check-account", () => ({ checkAccount: jest.fn() }));

const url = "https://genosai.dev/workspace/notes/my/9";
const say = (message: object) =>
    act(async () =>
        mockView.props.onMessage({ nativeEvent: { data: JSON.stringify(message), url } })
    );
const page = () => "/app/workspace/notes/my/9?bar=1";

const bar = {
    type: "bar",
    title: "Website Redesign",
    buttons: [{ id: "a/ask", label: "Ask AI about this note", icon: "ai" }],
    menu: [
        [{ id: "b/list", label: "List view", icon: "list", on: true }],
        [{ id: "b/delete", label: "Delete Note", icon: "delete", danger: true }],
    ],
};

beforeEach(() => {
    // A screen with a view of its own, as with a web app that cannot be sent from page to page.
    // With the view the app keeps: `kept-view.test.tsx`.
    keptView.tooOld(keptView.state().life);
    mockView.injected = [];
    title.now = "";
});

test("the screen keeps its own title until the page says one, and has no actions", async () => {
    await render(<GenosPage page={page} title="Board" />);
    expect(title.now).toBe("Board");
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
});

test("what the page holds is in the bar, and a tap goes back to the page", async () => {
    await render(<GenosPage page={page} title="" />);
    await say(bar);
    expect(title.now).toBe("Website Redesign");
    expect(screen.getByRole("button", { name: "More" })).toBeOnTheScreen();
    expect(screen.getByRole("menuitem", { name: "List view" })).toBeSelected();

    await act(async () =>
        fireEvent.press(screen.getByRole("button", { name: "Ask AI about this note" }))
    );
    await act(async () => fireEvent.press(screen.getByRole("menuitem", { name: "Delete Note" })));
    const told = mockView.injected.map((code) => code.match(/data:(".*")}\)\);true;$/)?.[1]);
    expect(told.map((data) => JSON.parse(JSON.parse(data!)))).toEqual([
        { type: "bar-action", id: "a/ask" },
        { type: "bar-action", id: "b/delete" },
    ]);
});

test("a link the page asks to copy is on the clipboard, and the bar says so", async () => {
    await render(<GenosPage page={page} title="" />);
    await say({ type: "copy-link", url });
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(url);
    expect(title.now).toBe("Link copied");
    expect(session.accessToken).not.toHaveBeenCalled();
});

test.each([
    [{ type: "copy-link", url: "https://other.example/x" }],
    [{ type: "copy-link", url: "some text" }],
    [{ type: "bar", title: 1, buttons: [], menu: [] }],
    [{ type: "bar", title: "", buttons: [{ id: "a", label: "A" }], menu: [] }],
    [{ type: "bar", title: "", buttons: [], menu: [{ id: "a", label: "A", icon: "add" }] }],
    [
        {
            type: "bar",
            title: "",
            buttons: Array.from({ length: 4 }, (_, i) => ({
                id: `${i}`,
                label: "A",
                icon: "add",
            })),
            menu: [],
        },
    ],
    [{ type: "bar", title: "x".repeat(201), buttons: [], menu: [] }],
])("the message %o is ignored", (message) => {
    expect(parseFromWeb(JSON.stringify(message))).toBeNull();
});
