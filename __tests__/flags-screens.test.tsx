import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert } from "react-native";

import { type DataState, retryData, useDataState } from "@/features/data/data";
import { FlaggedLink } from "@/features/flags/flagged-link";
import { FlaggedScreen } from "@/features/flags/flagged-screen";
import { RemindScreen } from "@/features/flags/remind-screen";
import { ApiError } from "@shared/api";
import { createChats } from "@shared/chats";

import { chatMessage, testFlags } from "./helpers/flags";
import { swipe } from "./helpers/swipes";

const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock("expo-router", () => ({
    Link: jest.requireActual("./helpers/link").Link,
    Color: {},
    useRouter: () => mockRouter,
}));
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me" } }),
}));
// The system's own picker has no stand-in for tests.
jest.mock("@react-native-community/datetimepicker", () => ({
    __esModule: true,
    default: (props: object) => {
        mockPicker = props as typeof mockPicker;
        return null;
    },
}));
let mockPicker: { value: Date; onChange: (event: unknown, date?: Date) => void };

const running: { stop(): void }[] = [];
beforeEach(() => jest.clearAllMocks());
afterEach(() => running.splice(0).forEach((one) => one.stop()));
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));

async function setup(...flagged: string[]) {
    const made = await testFlags({ now: () => Date.now() });
    await made.store.putChats(
        [
            {
                id: "c1",
                kind: 2,
                title: "Kiosk launch",
                unreadCount: 0,
                latestMessage: null,
                tsCreated: "2026-12-24T08:00:00Z",
            },
        ],
        []
    );
    await made.store.setMark("chats.as_of", String(Date.now()));
    const chats = createChats({ store: made.store, api: null, userId: "me", teamId: "t" });
    await chats.open();
    for (const id of flagged) {
        await made.store.save(chatMessage(id));
        made.flag(id);
    }
    await made.flags.onConnected();
    running.push(made.flags, chats);
    const state = { status: "ready", data: { flags: made.flags, chats } };
    jest.mocked(useDataState).mockReturnValue(state as unknown as DataState);
    return { ...made, chats };
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });

test("the way to the flagged messages is there only while there are some", async () => {
    const { flags } = await setup("m1", "m2");
    await render(<FlaggedLink />);
    await fireEvent.press(button("2 flagged messages"));
    expect(mockRouter.push).toHaveBeenCalledWith("/flagged");
    await act(async () => {
        await flags.unflag("m1");
        await flags.unflag("m2");
    });
    expect(screen.queryByRole("button")).toBeNull();
});

test("a flagged message says who wrote what and where, and opens at its place", async () => {
    await setup("m1");
    await render(<FlaggedScreen />);
    await fireEvent.press(button(/^Ben Okafor, Kiosk launch\. Words of m1\. /));
    expect(mockRouter.push).toHaveBeenCalledWith("/chat/c1?messageId=m1");
});

test("one that is done stays in its place, says so, and can be taken back", async () => {
    const { flags } = await setup("m1", "m2");
    await render(<FlaggedScreen />);
    await fireEvent.press(screen.getAllByRole("button", { name: "Mark done: Ben Okafor" })[1]!);
    await settle();
    expect(flags.get().open).toEqual(["m2"]);
    expect(button(/^Done\. Ben Okafor, Kiosk launch\. Words of m1/)).toBeOnTheScreen();
    await fireEvent.press(button("Reopen: Ben Okafor"));
    await settle();
    expect(flags.get().open).toEqual(["m2", "m1"]);
});

test("a swipe marks it done and back, or asks when to be reminded", async () => {
    const { flags } = await setup("m1");
    await render(<FlaggedScreen />);
    await swipe(0, 20, 700);
    await settle();
    expect(flags.get().open).toEqual([]);
    const say = (actionName: string) =>
        fireEvent(button(/Words of m1/), "accessibilityAction", { nativeEvent: { actionName } });
    await say("reopen");
    await settle();
    expect(flags.get().open).toEqual(["m1"]);
    await say("remind");
    expect(mockRouter.push).toHaveBeenLastCalledWith("/remind?messageId=m1");
});

test("without a connection it says so, and the message is not done", async () => {
    const { flags, link, chats } = await setup("m1");
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await render(<FlaggedScreen />);
    link.up = false;
    await act(async () => chats.onOffline());
    expect(screen.getByText(/^Offline\. Flagged messages as of /)).toBeOnTheScreen();
    await fireEvent.press(button("Mark done: Ben Okafor"));
    await settle();
    expect(alert).toHaveBeenCalledWith("No connection", expect.any(String));
    expect(flags.get().open).toEqual(["m1"]);
});

test("nothing flagged, a failure and the first load each look like what they are", async () => {
    const { flags, link, make } = await setup();
    const view = await render(<FlaggedScreen />);
    expect(screen.getByText("No flagged messages")).toBeOnTheScreen();
    await view.unmount();

    const first = make();
    running.push(first);
    const { chats } = (jest.mocked(useDataState)() as { data: object }).data as never;
    const state = { status: "ready", data: { flags: first, chats } } as unknown as DataState;
    jest.mocked(useDataState).mockReturnValue(state);
    await render(<FlaggedScreen />);
    expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
    link.up = false;
    await act(() => first.refresh());
    expect(screen.getByText("Couldn’t load your flagged messages")).toBeOnTheScreen();
    link.up = true;
    await fireEvent.press(button("Try again"));
    await settle();
    expect(screen.getByText("No flagged messages")).toBeOnTheScreen();
    expect(flags).toBeDefined();
});

test("data that could not be opened can be opened again", async () => {
    jest.mocked(useDataState).mockReturnValue({ status: "failed" });
    await render(<FlaggedScreen />);
    await fireEvent.press(button("Try again"));
    expect(retryData).toHaveBeenCalledTimes(1);
    await screen.unmount();
    await render(<RemindScreen messageId="m1" />);
    await fireEvent.press(button("Try again"));
    expect(retryData).toHaveBeenCalledTimes(2);
});

test("a reminder: one of the web's times, and then the sheet is gone", async () => {
    const { flags } = await setup();
    await render(<RemindScreen messageId="m1" />);
    for (const name of [/^In 20 minutes/, /^In 3 hours/, /^Tomorrow morning/]) {
        expect(button(name)).toBeOnTheScreen();
    }
    expect(screen.queryByRole("button", { name: "Remove reminder" })).toBeNull();
    const before = Date.now();
    await fireEvent.press(button(/^In 1 hour, /));
    await settle();
    const at = flags.get().reminders.get("m1")!;
    expect(at - before).toBeGreaterThanOrEqual(3_600_000);
    expect(at - before).toBeLessThan(3_610_000);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test("a sheet that was closed before the answer still says that it failed", async () => {
    const { link } = await setup();
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    link.refuse = new ApiError("server", 502);
    let answer = () => {};
    link.wait = new Promise((done) => (answer = done));
    const view = await render(<RemindScreen messageId="m1" />);
    await fireEvent.press(button(/^In 1 hour, /));
    await view.unmount();
    answer();
    await settle();
    expect(alert).toHaveBeenCalledWith("Remind me about this", "Genos didn’t answer. Try again");
});

test("a chosen time, starting from tomorrow morning; one that has passed is not sent", async () => {
    const { flags, server } = await setup();
    await render(<RemindScreen messageId="m1" />);
    expect(mockPicker.value.getHours()).toBe(9);
    await act(async () => mockPicker.onChange({}, new Date(Date.now() - 1_000)));
    await fireEvent.press(button("Set"));
    expect(
        screen.getByText("Choose a time in the future, within the next year")
    ).toBeOnTheScreen();
    expect(server.asked.filter((one) => one.startsWith("POST"))).toEqual([]);
    const chosen = new Date(Date.now() + 5 * 86_400_000);
    await act(async () => mockPicker.onChange({}, chosen));
    await fireEvent.press(button("Set"));
    await settle();
    expect(flags.get().reminders.get("m1")).toBe(chosen.getTime());
});

test("a reminder that is set shows, and can be removed", async () => {
    const { flags } = await setup();
    await flags.remind("m1", Date.now() + 90 * 60_000);
    await render(<RemindScreen messageId="m1" />);
    expect(screen.getByText(/^Reminder: .+\. Pick another time/)).toBeOnTheScreen();
    await fireEvent.press(button("Remove reminder"));
    await settle();
    expect(flags.get().reminders.size).toBe(0);
    expect(flags.get().flags.has("m1")).toBe(true);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test.each([
    [null, "You’re offline. Nothing was changed"],
    [new ApiError("rejected", 400, true), "Choose a time in the future, within the next year"],
    [new ApiError("server", 502), "Genos didn’t answer. Try again"],
])("a reminder that failed (%s) says why, and the sheet stays", async (problem, text) => {
    const { flags, link } = await setup();
    if (problem) link.refuse = problem;
    else link.up = false;
    await render(<RemindScreen messageId="m1" />);
    await fireEvent.press(button(/^In 1 hour, /));
    await settle();
    expect(screen.getByText(text)).toBeOnTheScreen();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(flags.get().reminders.size).toBe(0);
});
