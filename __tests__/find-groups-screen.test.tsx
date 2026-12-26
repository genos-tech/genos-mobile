import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert, type AlertButton } from "react-native";

import { FindGroupsScreen } from "@/features/chats/find-groups-screen";
import { NotInChat } from "@/features/chats/not-in-chat";
import { useDataState } from "@/features/data/data";
import { ApiError } from "@shared/api";
import type { FoundGroup } from "@shared/find-groups";

const mockRouter = { push: jest.fn(), dismissAll: jest.fn(), back: jest.fn(), replace: jest.fn() };
jest.mock("expo-router", () => {
    const { Pressable, TextInput } = jest.requireActual("react-native");
    const Stack = {
        SearchBar: (props: { placeholder: string; onChangeText: (event: object) => void }) => (
            <TextInput
                accessibilityLabel={props.placeholder}
                onChangeText={(text: string) => props.onChangeText({ nativeEvent: { text } })}
            />
        ),
        Toolbar: Object.assign(({ children }: { children: unknown }) => children, {
            Button: (props: { accessibilityLabel: string; onPress: () => void }) => (
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={props.accessibilityLabel}
                    onPress={props.onPress}
                />
            ),
        }),
    };
    return { Stack, useRouter: () => mockRouter, Color: {} };
});
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));

const group = (id: string, name: string, over: Partial<FoundGroup> = {}): FoundGroup => ({
    id,
    name,
    description: "",
    members: 3,
    isPrivate: false,
    picture: "",
    ...over,
});
const SHOP = group("shop", "Shop", { description: "Stock and the till" });
const PHOTO = group("photo", "Photography");
const PAY = group("pay", "Budget", { isPrivate: true, members: null });

const asked = new Set<string>();
const finder = { groups: jest.fn(), join: jest.fn(), ask: jest.fn(), asked };
const started = jest.fn(async () => "listed");
const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});

function setup(offline = false) {
    const list = { chats: [], offline, status: "ready" };
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: {
            chats: { subscribe: () => () => {}, get: () => list, started },
            groupFinder: finder,
        },
    } as never);
}

beforeEach(() => {
    jest.clearAllMocks();
    asked.clear();
    finder.groups.mockResolvedValue([SHOP, PHOTO, PAY]);
    finder.join.mockResolvedValue(undefined);
    finder.ask.mockResolvedValue(undefined);
    setup();
});

const row = (name: RegExp) => screen.getByRole("button", { name });
/** Presses a button of the last alert. */
const answer = (label: string) =>
    act(async () => {
        const buttons = alert.mock.calls.at(-1)?.[2] as AlertButton[];
        buttons.find(({ text }) => text === label)!.onPress?.();
    });

test("an open group is joined with a tap, and its chat opens", async () => {
    await render(<FindGroupsScreen />);
    expect(row(/^Photography\. Members: 3\. Join$/)).toBeOnTheScreen();
    await fireEvent.press(row(/^Shop\. Stock and the till\. Join$/));
    expect(finder.join).toHaveBeenCalledWith("shop");
    expect(started).toHaveBeenCalledWith("shop");
    expect(mockRouter.dismissAll).toHaveBeenCalled();
    expect(mockRouter.push.mock.calls).toEqual([["/chat/shop"]]);
    expect(alert).not.toHaveBeenCalled();
});

test("the owner of a private group is asked only after a yes, and the row says so", async () => {
    await render(<FindGroupsScreen />);
    await fireEvent.press(row(/^Budget\. Private\. Ask to join$/));
    expect(alert.mock.calls[0]!.slice(0, 2)).toEqual([
        "Ask to join Budget?",
        "Its owner gets your request.",
    ]);
    expect(finder.ask).not.toHaveBeenCalled();
    await answer("Ask to join");
    expect(finder.ask).toHaveBeenCalledWith(PAY);
    expect(row(/^Budget\. Private\. Asked$/)).toBeDisabled();
    expect(mockRouter.push).not.toHaveBeenCalled();
});

test("what was asked for before is still shown as asked", async () => {
    asked.add("pay");
    await render(<FindGroupsScreen />);
    expect(row(/^Budget\. Private\. Asked$/)).toBeDisabled();
});

test("one at a time: more taps join nothing else", async () => {
    let done = () => {};
    finder.join.mockReturnValue(new Promise<void>((resolve) => (done = resolve)));
    await render(<FindGroupsScreen />);
    await fireEvent.press(row(/^Shop/));
    expect(row(/^Shop/)).toBeBusy();
    await fireEvent.press(row(/^Photography/));
    expect(finder.join).toHaveBeenCalledTimes(1);
    await act(async () => done());
    expect(mockRouter.push.mock.calls).toEqual([["/chat/shop"]]);
});

test("closed while it joins, no chat opens over what is shown then", async () => {
    let done = () => {};
    finder.join.mockReturnValue(new Promise<void>((resolve) => (done = resolve)));
    const view = await render(<FindGroupsScreen />);
    await fireEvent.press(row(/^Shop/));
    await view.unmount();
    await act(async () => done());
    expect(started).toHaveBeenCalledWith("shop");
    expect(mockRouter.push).not.toHaveBeenCalled();
});

test("what did not work says why, and can be tried again", async () => {
    finder.join.mockRejectedValueOnce(new ApiError("offline", undefined, false, true));
    await render(<FindGroupsScreen />);
    await fireEvent.press(row(/^Shop/));
    expect(alert).toHaveBeenLastCalledWith(
        "Couldn’t join this group chat",
        "You’re offline. Try again when you’re connected."
    );
    finder.ask.mockRejectedValueOnce(new ApiError("not-found", 404, true));
    await fireEvent.press(row(/^Budget/));
    await answer("Ask to join");
    expect(alert).toHaveBeenLastCalledWith(
        "Couldn’t send your request",
        "Genos didn’t accept it."
    );
    expect(row(/^Budget\. Private\. Ask to join$/)).toBeEnabled();
    await fireEvent.press(row(/^Shop/));
    expect(mockRouter.push.mock.calls).toEqual([["/chat/shop"]]);
});

test("search, nothing found, and a team without other groups", async () => {
    const view = await render(<FindGroupsScreen />);
    const search = screen.getByLabelText("Search group chats");
    await fireEvent.changeText(search, "till");
    expect(row(/^Shop/)).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: /^Photography/ })).toBeNull();
    await fireEvent.changeText(search, "zzz");
    expect(screen.getByText("No group chats match")).toBeOnTheScreen();
    await view.unmount();
    finder.groups.mockResolvedValue([]);
    await render(<FindGroupsScreen />);
    expect(screen.getByText("No other group chats in your team")).toBeOnTheScreen();
});

test("without a connection it says so, and tries again", async () => {
    setup(true);
    finder.groups.mockRejectedValueOnce(new ApiError("offline"));
    await render(<FindGroupsScreen />);
    expect(screen.getByText("Couldn’t load the group chats")).toBeOnTheScreen();
    expect(screen.getByText("You’re offline. Try again when you’re connected.")).toBeOnTheScreen();
    await fireEvent.press(row(/^Try again$/));
    expect(row(/^Shop/)).toBeOnTheScreen();
});

test("a link to an open group offers to join it, in the place of the chat", async () => {
    await render(<NotInChat id="shop" />);
    expect(screen.getByRole("header", { name: "Shop" })).toBeOnTheScreen();
    await fireEvent.press(row(/^Join$/));
    expect(finder.join).toHaveBeenCalledWith("shop");
    expect(mockRouter.replace).toHaveBeenCalledWith("/chat/shop");
});

test("a link to a private group offers to ask, and then says that it was asked", async () => {
    await render(<NotInChat id="pay" />);
    await fireEvent.press(row(/^Ask to join$/));
    await answer("Ask to join");
    expect(row(/^Asked$/)).toBeDisabled();
});

test.each([
    ["one that is not told of", async () => [SHOP]],
    ["a list that could not be read", async () => Promise.reject(new ApiError("offline"))],
])("a link to %s says only that it is not available", async (_what, groups) => {
    finder.groups.mockImplementation(groups);
    await render(<NotInChat id="hidden" />);
    expect(screen.getByText("This chat isn’t available")).toBeOnTheScreen();
    expect(screen.queryByRole("button")).toBeNull();
});
