import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert } from "react-native";

import { AddPeopleScreen } from "@/features/chat-page/add-people-screen";
import { useDataState } from "@/features/data/data";
import { canAddPeople, createChatMembers, roomFor } from "@shared/chat-members";
import { type ChatProfile, readChatProfile } from "@shared/chat-profile";
import { ApiError } from "@shared/api";

const mockRouter = { back: jest.fn() };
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
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me", name: "Mika" } }),
}));

/** As the server sends it: everyone who is no editor is a viewer, the owner too. */
const member = (userId: string, more = {}) => ({
    userId,
    memberRole: "viewer",
    user: { userName: userId },
    ...more,
});
const chat = (kind: number, members: object[], more = {}) =>
    readChatProfile({ kind, title: "Design", ownerId: "me", ...more }, members);
const GROUP = chat(2, [member("me"), member("ben")]);
const colleague = (userId: string, name: string, external = false) => ({
    userId,
    name,
    detail: "",
    external,
});
const TEAM = [
    colleague("ben", "Ben"),
    colleague("clara", "Clara Lind"),
    colleague("dan", "Dan"),
    colleague("eve", "Eve Guest", true),
];

const NOBODY = new Set<string>();
const send = jest.fn();
const tell = jest.fn();
const read = jest.fn();
const load = jest.fn();
const people = jest.fn();

function show(profile: ChatProfile) {
    load.mockResolvedValue(profile);
    const none = { subscribe: () => () => {} };
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: {
            chatMembers: createChatMembers({ send, userId: "me", read, tell }),
            chatProfiles: { onChange: () => () => {}, kept: async () => null, load },
            presence: { ...none, get: () => NOBODY },
            starter: { people },
        },
    } as never);
    return render(<AddPeopleScreen id="c1" />);
}
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));
const box = (name: string) => screen.getByRole("checkbox", { name });
const add = () => screen.getByRole("button", { name: /^Add/ });
let alert: jest.SpyInstance;

beforeEach(() => {
    jest.clearAllMocks();
    people.mockResolvedValue(TEAM);
    send.mockResolvedValue({ ok: true });
    alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
});

test("who can bring others in", () => {
    const two = [member("me"), member("ben")];
    expect(canAddPeople(GROUP, "me")).toBe(true);
    expect(canAddPeople(chat(4, two), "ben")).toBe(true);
    expect(canAddPeople(GROUP, "clara")).toBe(false);
    expect(canAddPeople(GROUP, "ben")).toBe(true);
    expect(canAddPeople(chat(1, two), "me")).toBe(false);
    expect(canAddPeople(chat(3, two), "me")).toBe(false);
    expect(canAddPeople(chat(2, two, { archived: true }), "me")).toBe(false);
    expect(canAddPeople(chat(2, two, { hostTeamName: "Lindholm" }), "me")).toBe(false);
    expect(roomFor(GROUP)).toBeNull();
    expect(roomFor(chat(4, two))).toBe(8);
});

test("people of the team who are not in it are added, and told of a group", async () => {
    await show(GROUP);
    await settle();
    expect(screen.queryByRole("checkbox", { name: "Ben" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Eve Guest" })).toBeNull();
    expect(screen.getByText("People you add can see earlier messages.")).toBeOnTheScreen();
    expect(add()).toBeDisabled();
    await fireEvent.press(box("Clara Lind"));
    expect(mockHeader.options?.gestureEnabled).toBe(false);
    // The search hides one that is chosen; it is still added.
    await fireEvent.changeText(screen.getByLabelText("Search people"), "dan");
    await fireEvent.press(box("Dan"));
    await fireEvent.press(add());
    expect(send).toHaveBeenCalledWith("channel.member.add", {
        channel_id: "c1",
        user_ids: ["clara", "dan"],
    });
    expect(tell).toHaveBeenCalledWith(
        expect.objectContaining({ id: "c1", name: "Design" }),
        expect.arrayContaining([expect.objectContaining({ userId: "clara" })])
    );
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test("a chat of several people takes ten; the rest cannot be chosen", async () => {
    const nine = ["me", "b", "c", "d", "e", "f", "g", "h", "i"].map((id) => member(id));
    await show(chat(4, nine));
    await settle();
    expect(screen.getByText("0 chosen, room for 1 more")).toBeOnTheScreen();
    await fireEvent.press(box("Clara Lind"));
    expect(screen.getByText("1 chosen, room for 0 more")).toBeOnTheScreen();
    expect(box("Dan")).toBeDisabled();
    expect(box("Clara Lind")).toBeEnabled();
    await fireEvent.press(add());
    expect(tell).not.toHaveBeenCalled();
});

test("when it does not work, who was chosen stays and it is said why", async () => {
    await show(chat(4, [member("me")]));
    await settle();
    await fireEvent.press(box("Clara Lind"));
    // The answer was lost, and so was the question who is in it now.
    send.mockResolvedValueOnce(null);
    read.mockRejectedValueOnce(new ApiError("offline"));
    await fireEvent.press(add());
    expect(alert).toHaveBeenLastCalledWith("Not sure they were added", expect.any(String));
    send.mockResolvedValueOnce({
        ok: false,
        message: "409: A multi-person DM can have at most 10 members.",
    });
    await fireEvent.press(add());
    expect(alert).toHaveBeenLastCalledWith("Nobody was added", expect.stringMatching(/10 people/));
    expect(box("Clara Lind")).toBeChecked();
    expect(mockRouter.back).not.toHaveBeenCalled();
});

test("everyone is in it already; and a list that could not be read is read again", async () => {
    people.mockRejectedValueOnce(new ApiError("offline"));
    await show(chat(2, [member("me"), member("ben"), member("clara"), member("dan")]));
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(screen.getByText("Everyone in your team is already here")).toBeOnTheScreen();
});

test("the answer was lost, but they are in it: they are told, and the page closes", async () => {
    await show(GROUP);
    await settle();
    await fireEvent.press(box("Clara Lind"));
    send.mockResolvedValueOnce(null);
    read.mockResolvedValueOnce(["me", "ben", "clara"]);
    await fireEvent.press(add());
    expect(alert).not.toHaveBeenCalled();
    expect(tell).toHaveBeenCalledTimes(1);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
});
