import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert } from "react-native";

import { NewChatScreen } from "@/features/chats/new-chat-screen";
import { useDataState } from "@/features/data/data";
import { TabToolbar } from "@/features/navigation/tab-root";
import { ApiError } from "@shared/api";
import type { Chat } from "@shared/chats";
import type { Colleague } from "@shared/start-chat";

const mockRouter = { push: jest.fn(), dismiss: jest.fn(), back: jest.fn() };
const mockHeader: { options?: { title?: string; gestureEnabled?: boolean } } = {};
jest.mock("expo-router", () => {
    const { Pressable, Text, TextInput } = jest.requireActual("react-native");
    const Stack = {
        Screen: ({ options }: { options: object }) => {
            mockHeader.options = options;
            return null;
        },
        SearchBar: (props: { placeholder: string; onChangeText: (event: object) => void }) => (
            <TextInput
                accessibilityLabel={props.placeholder}
                onChangeText={(text: string) => props.onChangeText({ nativeEvent: { text } })}
            />
        ),
        Toolbar: Object.assign(({ children }: { children: unknown }) => children, {
            Spacer: () => null,
            Button: (props: {
                accessibilityLabel?: string;
                children?: string;
                disabled?: boolean;
                onPress: () => void;
            }) => (
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={props.accessibilityLabel ?? props.children}
                    accessibilityState={{ disabled: !!props.disabled }}
                    disabled={props.disabled}
                    onPress={props.onPress}
                >
                    <Text>{props.children}</Text>
                </Pressable>
            ),
        }),
    };
    return { Stack, useRouter: () => mockRouter, Color: {} };
});
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("@/platform/system", () => ({ hasTabBarAccessory: true }));
jest.mock("@/features/capture/use-capture", () => ({ useCapture: () => null }));

const person = (userId: string, name: string, over: Partial<Colleague> = {}): Colleague => ({
    userId,
    name,
    detail: "",
    external: false,
    ...over,
});
const TEAM = [
    person("ben", "Ben Okafor", { detail: "Front desk" }),
    person("clara", "Clara Lind"),
    person("eve", "Eve Guest", { detail: "Lindholm", external: true }),
];

const starter = { people: jest.fn(), direct: jest.fn(), group: jest.fn() };
const started = jest.fn(async () => "listed");
const refresh = jest.fn(async () => {});
const online = new Set(["clara"]);

function setup(rows: Chat[] = [], offline = false, groupFinder: object | null = null) {
    const list = { chats: rows, offline, status: "ready" };
    const chats = { subscribe: () => () => {}, get: () => list, started, refresh };
    const presence = { subscribe: () => () => {}, get: () => online };
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { chats, presence, starter, groupFinder },
    } as never);
}

beforeEach(() => {
    jest.clearAllMocks();
    starter.people.mockResolvedValue(TEAM);
    starter.direct.mockResolvedValue("c-new");
    starter.group.mockResolvedValue("g-new");
    setup();
});

const row = (name: RegExp) => screen.getByRole("button", { name });
const box = (name: RegExp) => screen.getByRole("checkbox", { name });
const create = () => screen.getByRole("button", { name: "Create" });
const opened = () => mockRouter.push.mock.calls.map(([path]) => path);

test("the people of the team, who is online, and a tap opens a new direct chat", async () => {
    await render(<NewChatScreen />);
    expect(mockHeader.options?.title).toBe("New chat");
    expect(row(/^Ben Okafor\. Front desk$/)).toBeOnTheScreen();
    expect(row(/^Clara Lind\. Online$/)).toBeOnTheScreen();
    expect(row(/^Eve Guest\. Lindholm$/)).toBeOnTheScreen();
    await fireEvent.press(row(/^Ben Okafor/));
    expect(starter.direct).toHaveBeenCalledWith("ben");
    expect(started).toHaveBeenCalledWith("c-new");
    expect(mockRouter.dismiss).toHaveBeenCalled();
    expect(opened()).toEqual(["/chat/c-new"]);
});

test("a person there is a chat with already is opened without asking the server", async () => {
    setup([{ id: "c-ben", kind: 1, dmPartner: { userId: "ben" } } as unknown as Chat]);
    await render(<NewChatScreen />);
    await fireEvent.press(row(/^Ben Okafor/));
    expect(starter.direct).not.toHaveBeenCalled();
    expect(opened()).toEqual(["/chat/c-ben"]);
});

test("while a chat is made, more taps make no second one", async () => {
    let done = (_id: string) => {};
    starter.direct.mockReturnValue(new Promise<string>((resolve) => (done = resolve)));
    await render(<NewChatScreen />);
    await fireEvent.press(row(/^Ben Okafor/));
    expect(row(/^Ben Okafor/)).toBeBusy();
    await fireEvent.press(row(/^Ben Okafor/));
    await fireEvent.press(row(/^Clara Lind/));
    expect(starter.direct).toHaveBeenCalledTimes(1);
    await act(async () => done("c-new"));
    expect(opened()).toEqual(["/chat/c-new"]);
});

test("search narrows the people, and says when nobody is found", async () => {
    await render(<NewChatScreen />);
    const search = screen.getByLabelText("Search people");
    await fireEvent.changeText(search, "cla");
    expect(screen.queryByRole("button", { name: /^Ben/ })).toBeNull();
    expect(row(/^Clara Lind/)).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "New group" })).toBeNull();
    await fireEvent.changeText(search, "zzz");
    expect(screen.getByText("No people found")).toBeOnTheScreen();
});

test("a group: choose people of the team, name it, create it", async () => {
    await render(<NewChatScreen />);
    await fireEvent.press(row(/^New group$/));
    expect(mockHeader.options?.title).toBe("New group");
    // Somebody of another team cannot be in it.
    expect(screen.queryByRole("checkbox", { name: /^Eve/ })).toBeNull();
    expect(create()).toBeDisabled();
    expect(mockHeader.options?.gestureEnabled).toBe(true);
    await fireEvent.press(box(/^Ben Okafor/));
    await fireEvent.press(box(/^Clara Lind/));
    await fireEvent.press(box(/^Clara Lind/));
    expect(box(/^Ben Okafor/)).toBeChecked();
    expect(box(/^Clara Lind/)).not.toBeChecked();
    // Pulling the sheet down would lose it.
    expect(mockHeader.options?.gestureEnabled).toBe(false);
    await fireEvent.changeText(screen.getByLabelText("Group name"), "Print shop");
    await fireEvent.press(create());
    expect(starter.group).toHaveBeenCalledWith("Print shop", false, ["ben"]);
    expect(started).toHaveBeenCalledWith("g-new");
    expect(opened()).toEqual(["/chat/g-new"]);
});

test("leads to the groups one is not in", async () => {
    setup([], false, {});
    await render(<NewChatScreen />);
    await fireEvent.press(row(/^Browse group chats$/));
    expect(opened()).toEqual(["/find-groups"]);
});

test("a private group is asked for as one", async () => {
    await render(<NewChatScreen />);
    await fireEvent.press(row(/^New group$/));
    await fireEvent.press(screen.getByRole("radio", { name: "People who ask" }));
    await fireEvent.changeText(screen.getByLabelText("Group name"), "Pay");
    await fireEvent.press(create());
    expect(starter.group).toHaveBeenCalledWith("Pay", true, []);
});

test("back keeps what was chosen for the group", async () => {
    await render(<NewChatScreen />);
    await fireEvent.press(row(/^New group$/));
    await fireEvent.changeText(screen.getByLabelText("Group name"), "Print shop");
    await fireEvent.press(box(/^Ben Okafor/));
    await fireEvent.press(row(/^Back$/));
    expect(mockHeader.options?.title).toBe("New chat");
    await fireEvent.press(row(/^New group$/));
    expect(screen.getByLabelText("Group name").props.value).toBe("Print shop");
    expect(box(/^Ben Okafor/)).toBeChecked();
});

test("a chat that could not be made says why, and keeps what was typed", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const said = () => alert.mock.calls.at(-1);
    starter.group.mockRejectedValueOnce(new ApiError("offline", undefined, false, true));
    await render(<NewChatScreen />);
    await fireEvent.press(row(/^New group$/));
    await fireEvent.changeText(screen.getByLabelText("Group name"), "Print shop");
    await fireEvent.press(create());
    expect(said()).toEqual([
        "Couldn’t start the chat",
        "You’re offline. Try again when you’re connected.",
    ]);
    expect(screen.getByLabelText("Group name").props.value).toBe("Print shop");
    expect(opened()).toEqual([]);
    starter.group.mockRejectedValueOnce(new ApiError("rejected", 400));
    await fireEvent.press(create());
    expect(said()?.[1]).toBe("Genos didn’t accept it.");
    starter.group.mockRejectedValueOnce(new ApiError("server", 403, false, false, true));
    await fireEvent.press(create());
    expect(said()?.[1]).toBe("Your plan has no room for another chat.");
    alert.mockRestore();
});

test("a group that may have been made is looked for before another try", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    starter.group.mockRejectedValueOnce(new ApiError("offline"));
    await render(<NewChatScreen />);
    await fireEvent.press(row(/^New group$/));
    await fireEvent.changeText(screen.getByLabelText("Group name"), "Print shop");
    await fireEvent.press(create());
    expect(alert).toHaveBeenLastCalledWith(
        "Couldn’t start the chat",
        "Genos didn’t answer. The group may exist now: look in your chats before you try again."
    );
    expect(refresh).toHaveBeenCalled();
    alert.mockRestore();
});

test("a direct chat can simply be tried again", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    starter.direct.mockRejectedValueOnce(new ApiError("offline"));
    await render(<NewChatScreen />);
    await fireEvent.press(row(/^Ben Okafor/));
    expect(alert).toHaveBeenLastCalledWith(
        "Couldn’t start the chat",
        "Genos didn’t answer. Try again."
    );
    await fireEvent.press(row(/^Ben Okafor/));
    expect(opened()).toEqual(["/chat/c-new"]);
    alert.mockRestore();
});

test("closed while the chat is being made, nothing is opened over what is shown then", async () => {
    let done = (_id: string) => {};
    starter.direct.mockReturnValue(new Promise<string>((resolve) => (done = resolve)));
    const view = await render(<NewChatScreen />);
    await fireEvent.press(row(/^Ben Okafor/));
    await view.unmount();
    await act(async () => done("c-new"));
    expect(started).toHaveBeenCalledWith("c-new");
    expect(mockRouter.dismiss).not.toHaveBeenCalled();
    expect(opened()).toEqual([]);
});

test("loading, then a failure that can be tried again", async () => {
    let fail = (_error: Error) => {};
    starter.people.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    await render(<NewChatScreen />);
    expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
    // A group could not be finished without the people.
    expect(screen.queryByRole("button", { name: "New group" })).toBeNull();
    await act(async () => fail(new ApiError("offline")));
    expect(screen.getByText("Couldn’t load the people")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "New group" })).toBeNull();
    await fireEvent.press(row(/^Try again$/));
    expect(row(/^Ben Okafor/)).toBeOnTheScreen();
});

test("alone in the team, it says so, and a group can still be made", async () => {
    starter.people.mockResolvedValue([]);
    await render(<NewChatScreen />);
    expect(screen.getByText("No one else in your team yet")).toBeOnTheScreen();
    expect(row(/^New group$/)).toBeOnTheScreen();
});

test("the sheet closes with its own button", async () => {
    await render(<NewChatScreen />);
    await fireEvent.press(row(/^Close$/));
    expect(mockRouter.back).toHaveBeenCalled();
});

test("the header of the chat list has the button for a new chat", async () => {
    await render(<TabToolbar search="chats" compose />);
    await fireEvent.press(row(/^New chat$/));
    expect(mockRouter.push).toHaveBeenCalledWith("/new-chat");
});

test("a direct chat that belongs to another team is not opened here, and says so", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    started.mockResolvedValueOnce("elsewhere");
    await render(<NewChatScreen />);
    await fireEvent.press(row(/^Ben Okafor/));
    expect(alert).toHaveBeenLastCalledWith(
        "Couldn’t start the chat",
        "Your chat with this person is in another of your teams. Open it there."
    );
    expect(opened()).toEqual([]);
    alert.mockRestore();
});

test("two quick taps on a person there is a chat with open it once", async () => {
    setup([{ id: "c-ben", kind: 1, dmPartner: { userId: "ben" } } as unknown as Chat]);
    await render(<NewChatScreen />);
    const ben = row(/^Ben Okafor/);
    await fireEvent.press(ben);
    await fireEvent.press(ben);
    expect(opened()).toEqual(["/chat/c-ben"]);
});

test("while a group is made, its button says so", async () => {
    starter.group.mockReturnValue(new Promise<string>(() => {}));
    await render(<NewChatScreen />);
    await fireEvent.press(row(/^New group$/));
    await fireEvent.changeText(screen.getByLabelText("Group name"), "Print shop");
    await fireEvent.press(create());
    expect(screen.getByRole("button", { name: "Creating…" })).toBeDisabled();
});

test("nobody is shown as online without a connection", async () => {
    setup([], true);
    await render(<NewChatScreen />);
    expect(row(/^Clara Lind$/)).toBeOnTheScreen();
    expect(screen.queryAllByTestId("online-dot", { includeHiddenElements: true })).toHaveLength(0);
});

test("a new group: its name first, then the people with their own search and how many", async () => {
    await render(<NewChatScreen />);
    await fireEvent.press(row(/^New group$/));
    await fireEvent.press(box(/^Ben Okafor/));
    expect(screen.getByRole("header", { name: "Members, 1 chosen" })).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Search people"), "zzz");
    expect(screen.getByLabelText("Group name")).toBeOnTheScreen();
    expect(screen.getByText("No people found")).toBeOnTheScreen();
    await fireEvent.press(row(/^Clear$/));
    expect(box(/^Ben Okafor/)).toBeChecked();
});
