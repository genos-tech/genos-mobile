import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as Localization from "expo-localization";
import { AccessibilityInfo, Alert, Linking } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { choices } from "@/features/choices/choices";
import { type DataState, retryData, useDataState } from "@/features/data/data";
import { InboxScreen } from "@/features/inbox/inbox-screen";
import { MIN_TOUCH } from "@/theme";
import { ApiError } from "@shared/api";

import {
    activity,
    FakeServer,
    item,
    question,
    settled,
    stopInboxes,
    testInbox,
} from "./helpers/inbox";
import { chooseFrom, menuChoices } from "./helpers/menu";
import { swipe } from "./helpers/swipes";

jest.mock("react-native-keyboard-controller", () => {
    const { createElement } = jest.requireActual("react");
    const { ScrollView } = jest.requireActual("react-native");
    return {
        KeyboardAwareScrollView: jest.fn((props: object) => createElement(ScrollView, props)),
    };
});
const mockRouter = { push: jest.fn(), navigate: jest.fn() };
jest.mock("expo-router", () => {
    const { useEffect } = jest.requireActual("react");
    return {
        router: {
            push: (path: string) => mockRouter.push(path),
            navigate: (path: string) => mockRouter.navigate(path),
        },
        useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
        useRouter: () => mockRouter,
        Link: jest.requireActual("./helpers/link").Link,
        Color: {},
    };
});
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
// The line with "Undo" is its own component, with its own tests.
const mockOffered = jest.fn();
jest.mock("@/components/undo", () => ({
    offerUndo: (text: string, undo: () => void) => mockOffered(text, undo),
    UndoBar: () => null,
}));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me" } }),
}));

beforeEach(() => jest.clearAllMocks());
afterEach(stopInboxes);

const CHATS = {
    chats: [{ id: "c1", kind: 2, title: "Kiosk launch", unreadCount: 0, latestMessage: null }],
};

function full() {
    const server = new FakeServer();
    server.questions = [question(31)];
    server.items = [
        item(2, 4, { itemOptionals: { note_title: "Demo script", note_type: 1, note_id: 7 } }),
        item(3, 9, {
            itemOptionals: {
                kind: "todo_reminder",
                preview: "Call the print shop",
                href: "/workspace/todo/2026-12-24/item/5",
            },
        }),
    ];
    server.activities = [activity("a"), activity("b", { isRead: true })];
    return server;
}

async function setup(server = full(), load = true) {
    const made = await testInbox(server);
    const chats = { subscribe: () => () => {}, get: () => CHATS };
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { inbox: made.inbox, chats },
    } as unknown as DataState);
    if (load) await made.inbox.onConnected();
    await render(<InboxScreen />);
    return made;
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
/** Runs what a tap started. */
const after = (test: () => boolean | undefined) => act(() => settled(test));

test("everything in its order, each with one name that says it all", async () => {
    await setup();
    expect(screen.getAllByRole("header").map((one) => one.props.accessibilityLabel)).toEqual([
        "Requests, 2",
        "Activities, 2",
    ]);
    expect(
        button(
            /^Which paper width\?\. Question from your AI app, recommended: 80 mm\. KSK-198 Order printer paper, Due /
        )
    ).toBeOnTheScreen();
    expect(button("Clara Jensen wants access to your note. Demo script")).toBeOnTheScreen();
    expect(
        button(/^New\. Ben Okafor mentioned you in Kiosk launch\. Words of a\. /)
    ).toBeOnTheScreen();
    expect(button(/^Ben Okafor mentioned you in Kiosk launch\. Words of b\. /)).toBeOnTheScreen();
    // Only what is new can be ticked off.
    expect(screen.getAllByRole("button", { name: /^Mark as done/ })).toHaveLength(2);
});

test("an answer takes the place of the buttons", async () => {
    const { server } = await setup();
    await fireEvent.press(button("80 mm"));
    await after(() => server.answered.length === 1);
    expect(await screen.findByText("Answered: 80 mm")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "58 mm" })).toBeNull();
    expect(screen.getByLabelText("Requests, 1")).toBeOnTheScreen();
});

test("news is spoken once; what was there before is not", async () => {
    const speak = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions");
    const { server, inbox } = await setup();
    server.up = false;
    await act(() => inbox.onOffline());
    await fireEvent.press(button("80 mm"));
    await screen.findByText("80 mm. Sent when you’re online");
    expect(speak.mock.calls.map(([said]) => said)).toEqual(["80 mm. Sent when you’re online"]);
    await screen.unmount();
    await render(<InboxScreen />);
    expect(screen.getByText("80 mm. Sent when you’re online")).toBeOnTheScreen();
    expect(speak).toHaveBeenCalledTimes(1);
});

test("offline, the choice stays readable with when it goes", async () => {
    const { server, inbox } = await setup();
    server.up = false;
    await act(() => inbox.onOffline());
    expect(screen.getByText(/^Offline\. Inbox as of /)).toBeOnTheScreen();
    await fireEvent.press(button("80 mm"));
    expect(await screen.findByText("80 mm. Sent when you’re online")).toBeOnTheScreen();
    await fireEvent.press(button("Approve"));
    expect(await screen.findByText("Approve. Sent when you’re online")).toBeOnTheScreen();
});

test("reject says so in its place, and the person is told", async () => {
    const { server } = await setup();
    await fireEvent.press(button("Reject"));
    await after(() => server.notices.length === 1);
    expect(await screen.findByText("Rejected")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
});

test("the server says no: a word about it, and the buttons are back", async () => {
    const { server, inbox } = await setup();
    server.refuse.set("POST /api/v2/task/questions/answer/", new ApiError("forbidden", 403, true));
    await fireEvent.press(button("80 mm"));
    await after(() => inbox.get().requests.some((one) => one.refused));
    expect(screen.getByText(/^Genos didn’t accept this answer/)).toBeOnTheScreen();
    expect(button("80 mm")).toBeEnabled();
});

test("a tap opens the thing and ticks it off; the check mark only ticks it off", async () => {
    const { server } = await setup();
    await fireEvent.press(button(/^New\. Ben Okafor/));
    expect(mockRouter.push).toHaveBeenCalledWith("/chat/c1");
    await after(() => server.activities[0]!.isRead === true);
    mockRouter.push.mockClear();
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    await fireEvent.press(button("Mark as done: Reminder for this to-do"));
    await after(() => server.items[1]!.isRead === true);
    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /^Mark as done/ })).toBeNull();
    expect(screen.getByLabelText("Activities")).toBeOnTheScreen();
    await fireEvent.press(button(/^Reminder for this to-do/));
    expect(mockRouter.push).toHaveBeenLastCalledWith("/todo?id=5");
    expect(open).not.toHaveBeenCalled();
});

test("a swipe ticks a row off, or asks when to be reminded of its message", async () => {
    const { server } = await setup();
    const row = () => screen.getAllByRole("button", { name: /^(New\. )?Ben Okafor/ })[0]!;
    const names = () => row().props.accessibilityActions.map(({ name }: { name: string }) => name);
    expect(names()).toEqual(["peek", "done", "remind", "person"]);
    await swipe(0, 20, 700);
    await after(() => server.activities[0]!.isRead === true);
    // It stays in its place, and can be made new again.
    expect(names()).toEqual(["peek", "unread", "remind", "person"]);
    await fireEvent(row(), "accessibilityAction", { nativeEvent: { actionName: "remind" } });
    expect(mockRouter.push).toHaveBeenCalledWith(expect.stringMatching(/^\/remind\?messageId=.+/));
    // A to-do has no message.
    expect(button(/^(New\. )?Reminder for this to-do/).props.accessibilityActions).toEqual([
        { name: "done", label: "Done" },
    ]);
});

test("a Done can be taken back for a moment, and the row is new again", async () => {
    const { server } = await setup();
    const row = () => screen.getAllByRole("button", { name: /^(New\. )?Ben Okafor/ })[0]!;
    await swipe(0, 20, 700);
    await after(() => server.activities[0]!.isRead === true);
    expect(mockOffered).toHaveBeenCalledWith("Marked done", expect.any(Function));
    const [, undo] = mockOffered.mock.calls[0]!;
    await act(async () => undo());
    await after(() => server.activities[0]!.isRead === false);
    expect(row().props.accessibilityLabel).toMatch(/^New\. /);
});

test("a read row can be made unread, also after the list is asked for again", async () => {
    const { server, inbox } = await setup();
    // "b" is read: a swipe, its menu and the screen reader all have "Unread".
    const row = () => screen.getByRole("button", { name: /Words of b/ });
    const names = () => row().props.accessibilityActions.map(({ name }: { name: string }) => name);
    expect(names()).toEqual(["peek", "unread", "remind", "person"]);
    const before = inbox.get().unread;
    await fireEvent(row(), "accessibilityAction", { nativeEvent: { actionName: "unread" } });
    await after(() => server.activities[1]!.isRead === false);
    expect(row().props.accessibilityLabel).toMatch(/^New\. /);
    expect(names()).toEqual(["peek", "done", "remind", "person"]);
    await act(async () => void (await inbox.refresh()));
    expect(row().props.accessibilityLabel).toMatch(/^New\. /);
    expect(inbox.get().unread).toBe(before + 1);
});

test("a swipe of a read row makes it unread, also without a network", async () => {
    const server = full();
    server.activities = [activity("b", { isRead: true })];
    server.items = [];
    const { inbox } = await setup(server);
    server.up = false;
    await swipe(0, 20, 700);
    await after(() => inbox.get().unread === 1);
    expect(screen.getByRole("button", { name: /^New\. Ben Okafor/ })).toBeOnTheScreen();
});

test("a read row about an item has an action too", async () => {
    const server = new FakeServer();
    server.items = [
        item(3, 9, {
            isRead: true,
            itemOptionals: { kind: "todo_reminder", preview: "Call the print shop", href: "/x" },
        }),
    ];
    await setup(server);
    const row = () => button(/Reminder for this to-do/);
    expect(row().props.accessibilityActions).toEqual([{ name: "unread", label: "Unread" }]);
    await fireEvent(row(), "accessibilityAction", { nativeEvent: { actionName: "unread" } });
    await after(() => server.items[0]!.isRead === false);
});

test("a row marked unread among the unread leaves again when it is ticked off", async () => {
    const { inbox } = await setup();
    const row = () => screen.queryByRole("button", { name: /Words of a/ });
    const choose = (actionName: string) =>
        fireEvent(row()!, "accessibilityAction", { nativeEvent: { actionName } });
    await fireEvent.press(button("Unread"));
    // Opened, so it is kept in sight; then unread again, then done.
    await fireEvent.press(row()!);
    await after(() =>
        inbox.get().activities.some((one) => one.entry.key === "feed:a" && one.read)
    );
    await choose("unread");
    await after(() =>
        inbox.get().activities.every((one) => one.entry.key !== "feed:a" || !one.read)
    );
    await choose("done");
    await after(() =>
        inbox.get().activities.every((one) => one.entry.key !== "feed:a" || one.read)
    );
    expect(row()).toBeNull();
    // The choice is kept, for the tests that follow too.
    await fireEvent.press(button("All"));
});

test("opening a row ticks it off without offering to take it back", async () => {
    const { server } = await setup();
    await fireEvent.press(screen.getAllByRole("button", { name: /^New\. Ben Okafor/ })[0]!);
    await after(() => server.activities[0]!.isRead === true);
    expect(mockOffered).not.toHaveBeenCalled();
});

test("a question opens its task, a request its note, a reply its thread", async () => {
    const server = full();
    server.activities = [
        activity("r", {
            activityType: 1,
            message: {
                id: "m",
                isThreadReply: true,
                threadRootId: "root",
                body: [],
                bodyText: "Yes",
            },
        }),
    ];
    await setup(server);
    await fireEvent.press(button(/^Which paper width/));
    await fireEvent.press(button(/^Clara Jensen wants/));
    await fireEvent.press(button(/^New\. Ben Okafor replied to your message/));
    expect(mockRouter.push.mock.calls).toEqual([
        ["/task/198?commentId=31"],
        ["/note/7?kind=personal"],
        ["/chat/c1/thread/root"],
    ]);
});

test("a question without options takes the person's own words", async () => {
    const server = new FakeServer();
    server.questions = [question(1, { options: [], recommendation: null, due_date: null })];
    await setup(server);
    expect(button("Send")).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText("Your answer"), "  The wide one ");
    await fireEvent.press(button("Send"));
    await after(() => server.answered.length === 1);
    expect(await screen.findByText("Answered: The wide one")).toBeOnTheScreen();
});

test("a recommendation that is no option is there to read", async () => {
    const server = new FakeServer();
    server.questions = [question(1, { options: [], recommendation: "Aurora" })];
    await setup(server);
    expect(screen.getByText("recommended: Aurora")).toBeOnTheScreen();
    expect(button(/recommended: Aurora/)).toBeOnTheScreen();
});

test("the recommended button is the server's, and the reason stays to read", async () => {
    const server = new FakeServer();
    server.questions = [question(1, { recommendation: "58 mm, as the old printer needs it" })];
    server.questions[0]!.recommended_option = "58 mm";
    await setup(server);
    expect(screen.getByText("recommended: 58 mm, as the old printer needs it")).toBeOnTheScreen();
    expect(button("58 mm").props.accessibilityHint).toBe("recommended");
    expect(button("80 mm").props.accessibilityHint).toBeUndefined();
});

test("no button is marked when the server is not sure", async () => {
    const server = new FakeServer();
    server.questions = [question(1, { recommended_option: null })];
    await setup(server);
    expect(screen.getByText("recommended: 80 mm")).toBeOnTheScreen();
    expect(button("80 mm").props.accessibilityHint).toBeUndefined();
});

test("what the app cannot answer opens the website", async () => {
    const server = new FakeServer();
    server.items = [item(1, 7, { itemBody: { title: "Lindholm asks to connect", text: "" } })];
    await setup(server);
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    await fireEvent.press(screen.getByRole("link", { name: "Open genosai.dev" }));
    expect(open).toHaveBeenCalledWith("https://genosai.dev/workspace/inbox");
});

test("loading, then nothing at all", async () => {
    const server = new FakeServer();
    let release = () => {};
    server.gate = new Promise((done) => (release = done));
    const { inbox } = await setup(server, false);
    expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
    expect(screen.queryByText("All caught up")).toBeNull();
    release();
    await after(() => inbox.get().status === "ready");
    expect(screen.getByText("All caught up")).toBeOnTheScreen();
    expect(screen.queryByRole("header", { name: /Requests/ })).toBeNull();
});

test("a failure says so and can be tried again; so can a device copy that does not open", async () => {
    const server = full();
    server.up = false;
    const { inbox } = await setup(server, false);
    await act(() => inbox.refresh());
    expect(screen.getByText("Couldn’t load your inbox")).toBeOnTheScreen();
    server.up = true;
    await fireEvent.press(button("Try again"));
    await after(() => inbox.get().status === "ready");
    expect(button("80 mm")).toBeOnTheScreen();

    jest.mocked(useDataState).mockReturnValue({ status: "failed" });
    await screen.rerender(<InboxScreen />);
    await fireEvent.press(button("Try again"));
    expect(retryData).toHaveBeenCalled();
});

test("a full device says that nothing was done", async () => {
    const { store } = await setup();
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    jest.spyOn(store, "putWaiting").mockRejectedValue(new Error("disk full"));
    await fireEvent.press(button("80 mm"));
    await act(async () => {});
    expect(alert).toHaveBeenCalledWith("This could not be kept", expect.any(String));
    expect(button("80 mm")).toBeEnabled();
});

test("what came of an answer goes when the person has moved on", async () => {
    const { server, inbox } = await setup();
    await fireEvent.press(button("80 mm"));
    await after(() => server.answered.length === 1);
    await screen.findByText("Answered: 80 mm");
    await screen.unmount();
    expect(inbox.get().requests).toHaveLength(1);
});

/** A question of this person's own AI app, as the server lists it. */
const askedBy = (asked_via: unknown, over: Record<string, unknown> = {}) => {
    const server = new FakeServer();
    server.questions = [question(31, { asked_via, ...over })];
    return server;
};
const CLAUDE = { kind: "oauth", app: "claude", client_name: "Claude Code" };

test.each([
    ["Claude", CLAUDE, "Question from Claude"],
    ["ChatGPT", { kind: "oauth", app: "chatgpt", client_name: "x" }, "Question from ChatGPT"],
    ["another app", { kind: "oauth", client_name: " Cursor\n" }, "Question from Cursor"],
    [
        "a name with characters that turn text around",
        { kind: "oauth", client_name: "Cur\u202esor\u200b" },
        "Question from Cursor",
    ],
    [
        "a key, whose name is not an app's",
        { kind: "api_key", key_name: "nightly script", key_prefix: "gk_1" },
        "Question from your AI app",
    ],
    ["an app the server does not name", null, "Question from your AI app"],
    [
        "odd values",
        { kind: "oauth", app: "toString", client_name: "  " },
        "Question from your AI app",
    ],
])("a question says which app asked: %s", async (_, via, said) => {
    await setup(askedBy(via));
    expect(screen.getByText(said)).toBeOnTheScreen();
    expect(screen.queryByText(/nightly script/)).toBeNull();
});

test("a question somebody else's app asked still says who that is", async () => {
    await setup(askedBy(CLAUDE, { asked_by: { id: "ben", name: "Ben Okafor" } }));
    expect(screen.getByText("Question from Ben Okafor")).toBeOnTheScreen();
});

test.each([
    [CLAUDE, "Claude からの質問"],
    [{ kind: "oauth", app: "chatgpt" }, "ChatGPT からの質問"],
    [{ kind: "oauth", client_name: "Cursor" }, "Cursor からの質問"],
    [null, "あなたの AI アプリからの質問"],
])("in Japanese", async (via, said) => {
    const locales = jest
        .spyOn(Localization, "useLocales")
        .mockReturnValue([{ languageCode: "ja" } as Localization.Locale]);
    await setup(askedBy(via));
    expect(screen.getByText(said)).toBeOnTheScreen();
    locales.mockRestore();
});

test("the keyboard gets its room without the list jumping under the bar", async () => {
    await setup();
    const [props] = jest.mocked(KeyboardAwareScrollView).mock.lastCall!;
    // Room below the field for the button that sends.
    expect(props.bottomOffset).toBeGreaterThanOrEqual(MIN_TOUCH);
    expect(props).not.toHaveProperty("automaticallyAdjustKeyboardInsets");
});

test("mark all says how many it did, and takes them back", async () => {
    const server = full();
    server.activities.push(activity("e"));
    const { inbox } = await setup(server);
    const unread = inbox.get().unread;
    await fireEvent.press(button("Mark all as done"));
    await after(() => mockOffered.mock.calls.length === 1);
    expect(mockOffered).toHaveBeenCalledWith(`${unread} marked done`, expect.any(Function));
    expect(inbox.get().unread).toBe(0);
    // Nothing new, nothing to mark.
    expect(screen.queryByRole("button", { name: "Mark all as done" })).toBeNull();
    const [, undo] = mockOffered.mock.calls[0]!;
    await act(async () => undo());
    await after(() => inbox.get().unread === unread);
    expect(server.calls.some((call) => /mark-read|read-batch/.test(call))).toBe(false);
});

test("only the unread, when asked for; what is opened stays until the filter is touched", async () => {
    const { inbox } = await setup();
    const row = (words: string) => screen.queryByRole("button", { name: new RegExp(words) });
    expect(button("All")).toBeSelected();
    await fireEvent.press(button("Unread"));
    expect(row("Words of a")).toBeOnTheScreen();
    expect(row("Words of b")).toBeNull();
    // A request waits, so it is there.
    expect(button("80 mm")).toBeOnTheScreen();
    await fireEvent.press(row("Words of a")!);
    await after(() =>
        inbox.get().activities.every((one) => one.entry.key !== "feed:a" || one.read)
    );
    expect(row("Words of a")).toBeOnTheScreen();
    await fireEvent.press(button("All"));
    await fireEvent.press(button("Unread"));
    expect(row("Words of a")).toBeNull();
    expect(row("Words of b")).toBeNull();
});

test("nothing unread says so, and gives everything back", async () => {
    const server = new FakeServer();
    server.activities = [activity("b", { isRead: true })];
    await setup(server);
    await fireEvent.press(button("Unread"));
    expect(screen.getByText("Nothing unread")).toBeOnTheScreen();
    await fireEvent.press(button("Show all"));
    expect(button(/Words of b/)).toBeOnTheScreen();
});

test("giving the team away is asked about once more; turning it down is not", async () => {
    const server = new FakeServer();
    server.items = [
        item(1, 5, {
            requestStatus: "pending",
            itemOptionals: { team_name: "Kiosk", deadline: "2027-01-20T09:00:00.000Z" },
        }),
    ];
    await setup(server);
    expect(screen.getByText(/^Answer by .+, or they can take ownership$/)).toBeOnTheScreen();
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await fireEvent.press(button("Approve"));
    expect(server.decided).toEqual([]);
    const [title, body, buttons] = alert.mock.calls[0]!;
    expect(title).toBe("Make Clara Jensen the owner?");
    expect(body).toContain("Kiosk");
    await act(async () => buttons![1]!.onPress!());
    await after(() => server.decided.length === 1);
    expect(server.decided[0]).toEqual({ item_id: 1, decision: "approve" });
});

test("a share says where it is once it is accepted", async () => {
    const server = new FakeServer();
    server.items = [
        item(3, 8, {
            requestStatus: "pending",
            itemOptionals: {
                grant_id: "g-1",
                object_type: "project",
                object_name: "Order paper",
                owner_team_name: "Lindholm",
            },
        }),
    ];
    await setup(server);
    expect(
        screen.getByLabelText(/^Lindholm wants to share a project with your team\. Order paper/)
    ).toBeOnTheScreen();
    await fireEvent.press(button("Approve"));
    expect(await screen.findByText("Approved. It’s in your projects now.")).toBeOnTheScreen();
});

test("a report opens in the app, not in the browser", async () => {
    const server = new FakeServer();
    server.items = [item(1, 10, { itemBody: { title: "Morning report", text: "2 late" } })];
    await setup(server);
    await fireEvent.press(button(/^New\. Morning report/));
    expect(mockRouter.push.mock.calls).toEqual([["/genos-report/item%3A1"]]);
});

/** A mention, a comment and a task given, besides the requests and a reminder. */
function ofEveryKind() {
    const server = full();
    const words = (text: string) => ({
        message: {
            ...(activity("x").message as object),
            id: `m-${text}`,
            bodyText: text,
            body: [],
        },
    });
    server.activities = [
        activity("a"),
        activity("c", { activityType: 1, ...words("A comment") }),
        activity("g", { meta: { taskAssign: true }, ...words("A task") }),
        activity("h", { meta: { taskAssign: true }, isRead: true, ...words("An old task") }),
    ];
    return server;
}
const shown = (words: RegExp) => screen.queryByRole("button", { name: words });

test("one kind shows only its rows, says so, and one tap takes it off", async () => {
    await setup(ofEveryKind());
    expect(menuChoices("Filter")).toEqual([
        "Everything",
        "Mentions",
        "Comments and replies",
        "Tasks given to you",
        "Reactions",
    ]);
    await chooseFrom("Filter", "Tasks given to you");
    expect(shown(/A task/)).toBeOnTheScreen();
    expect(shown(/An old task/)).toBeOnTheScreen();
    expect(shown(/Words of a/)).toBeNull();
    expect(shown(/A comment/)).toBeNull();
    expect(shown(/^(New\. )?Reminder for this to-do/)).toBeNull();
    // A request waits for an answer: no kind hides it.
    expect(button("80 mm")).toBeOnTheScreen();
    // Unread still narrows on top of it.
    await fireEvent.press(button("Unread"));
    expect(shown(/A task/)).toBeOnTheScreen();
    expect(shown(/An old task/)).toBeNull();
    await fireEvent.press(button("All"));
    await fireEvent.press(button("Tasks given to you. Show everything"));
    expect(shown(/Words of a/)).toBeOnTheScreen();
    expect(shown(/^(New\. )?Reminder for this to-do/)).toBeOnTheScreen();
});

test("mark all with a kind on says how many, and marks only those", async () => {
    const { inbox } = await setup(ofEveryKind());
    const unread = inbox.get().unread;
    await chooseFrom("Filter", "Tasks given to you");
    await fireEvent.press(button("Mark all as done (1)"));
    await after(() => inbox.get().unread === unread - 1);
    expect(mockOffered).toHaveBeenCalledWith("1 marked done", expect.any(Function));
    expect(
        inbox
            .get()
            .activities.filter((one) => one.read)
            .map((one) => one.entry.key)
            .sort()
    ).toEqual(["feed:g", "feed:h"]);
    await chooseFrom("Filter", "Everything");
    expect(button("Mark all as done")).toBeOnTheScreen();
});

test("a kind with nothing in it says so, under the requests too, and leads back", async () => {
    await setup(ofEveryKind());
    await chooseFrom("Filter", "Reactions");
    expect(screen.getByText("No reactions")).toBeOnTheScreen();
    expect(button("80 mm")).toBeOnTheScreen();
    await fireEvent.press(button("Show everything"));
    expect(shown(/Words of a/)).toBeOnTheScreen();
    expect(screen.queryByText("No reactions")).toBeNull();
});

test("the chosen kind is kept, and alone in the list it says when it is empty", async () => {
    const server = new FakeServer();
    server.activities = [activity("a")];
    await setup(server);
    await chooseFrom("Filter", "Mentions");
    expect(choices.get().inboxKind).toBe("mention");
    await chooseFrom("Filter", "Comments and replies");
    expect(screen.getByText("No comments or replies")).toBeOnTheScreen();
    await fireEvent.press(button("Show everything"));
    expect(choices.get().inboxKind).toBe("all");
});

test("with only the unread, a kind without one names the kind and claims nothing more", async () => {
    const server = new FakeServer();
    server.activities = [activity("a", { isRead: true }), activity("c", { activityType: 1 })];
    await setup(server);
    await chooseFrom("Filter", "Mentions");
    await fireEvent.press(button("Unread"));
    expect(screen.getByRole("header", { name: "Mentions" })).toBeOnTheScreen();
    expect(screen.getByText("Nothing unread")).toBeOnTheScreen();
    expect(screen.queryByText("You’ve seen everything here.")).toBeNull();
    await fireEvent.press(button("Show all"));
    expect(button(/Words of a/)).toBeOnTheScreen();
    await fireEvent.press(button("Mentions. Show everything"));
});
