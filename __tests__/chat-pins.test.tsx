import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { Alert } from "react-native";

import { PinnedScreen } from "@/features/chat-page/pinned-screen";
import { ChatProfileScreen } from "@/features/chat-page/profile-screen";
import { type Api, ApiError } from "@shared/api";
import { canPin, createChatPins } from "@shared/chat-pins";
import type { Message } from "@shared/messages";

import { safetyOf } from "./helpers/safety";

const mockData: Record<string, unknown> = {};
jest.mock("@/features/data/data", () => ({
    useDataState: () => ({ status: "ready", data: mockData }),
    retryData: jest.fn(),
}));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me", name: "Mika" } }),
}));
jest.mock("expo-router", () => ({
    Link: jest.requireActual("./helpers/link").Link,
    router: { push: jest.fn() },
    useNavigation: () => ({ isFocused: () => true }),
    useFocusEffect: () => {},
    Stack: { Screen: () => null },
}));

const TIME = "2026-12-01T10:00:00.000Z";
const message = (id: string, more: object = {}): Message => ({
    id,
    channelId: "c1",
    seq: 1,
    isThreadReply: false,
    sender: { userId: "ben", userName: "Ben" },
    body: [{ type: "paragraph", content: [{ type: "text", text: `Text ${id}`, styles: {} }] }],
    tsSent: TIME,
    tsUpdated: TIME,
    deletedAt: null,
    ...more,
});
const row = (id: string, by: string | null = "Clara", more = {}) => ({
    id: `pin-${id}`,
    messageId: id,
    pinnedBy: by && { userId: "x", username: by },
    message: message(id, more),
});
const mine = { sender: { userId: "me", userName: "Mika" } };
const answer = (pins: object[], hiddenCount = 0) => ({ pins, hiddenCount, limit: 50 });

function use(...answers: unknown[]) {
    const kept = new Map<string, string>();
    const store = {
        mark: async (key: string) => kept.get(key) ?? null,
        setMark: async (key: string, value: string) => void kept.set(key, value),
    };
    const get = jest.fn(async (_path: string) => {
        const next = answers.length > 1 ? answers.shift() : answers[0];
        if (next instanceof Error) throw next;
        return next;
    });
    const send = jest.fn(
        async (_name: string, _payload: unknown): Promise<unknown> => ({ ok: true })
    );
    const pins = createChatPins({ store, api: { get } as unknown as Api, send, myName: "Mika" });
    Object.assign(mockData, { chatPins: pins, chatProfiles: undefined, chats: undefined });
    delete mockData.safety;
    return { kept, get, send, pins };
}
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));
const shown = (pins: ReturnType<typeof use>["pins"]) =>
    pins.get("c1")?.list.map((pin) => pin.message.id) ?? null;

test("the list is read when a screen needs it, kept, and shown at once the next time", async () => {
    const { pins, get, kept } = use(answer([row("m1"), row("m2", null, { deletedAt: TIME })]));
    expect(shown(pins)).toBeNull();
    const over = pins.watch("c1");
    await settle();
    expect(get).toHaveBeenCalledWith("/api/v3/channels/c1/message_pins/");
    expect(shown(pins)).toEqual(["m1"]);
    over();
    expect(shown(pins)).toBeNull();
    expect(kept.get("chat-pins:c1")).toContain("Text m1");

    get.mockRejectedValue(new ApiError("offline"));
    pins.watch("c1");
    await settle();
    expect(shown(pins)).toEqual(["m1"]);
    expect(pins.failed("c1")).toBe(true);
});

test("a server that does not know pins gives no list", async () => {
    const { pins, get } = use(answer([row("m1")]), new ApiError("not-found", 404, false));
    pins.watch("c1");
    await settle();
    // Not the API's own word: something between the app and it.
    pins.onConnected();
    await settle();
    expect(shown(pins)).toEqual(["m1"]);
    expect(pins.failed("c1")).toBe(true);
    get.mockRejectedValue(new ApiError("not-found", 404, true));
    pins.onConnected();
    await settle();
    expect(pins.get("c1")).toBeNull();
});

test("a pin shows at once; one that is refused goes away, and the others keep their place", async () => {
    const { pins, get, send } = use(answer([row("m1"), row("m2"), row("m3")]));
    pins.watch("c1");
    await settle();
    const pinned = pins.pin(message("m4"), true);
    await Promise.resolve();
    expect(shown(pins)).toEqual(["m4", "m1", "m2", "m3"]);
    expect(await pinned).toBe("done");
    expect(send).toHaveBeenLastCalledWith("message_pin.add", { message_id: "m4" });

    // The list is read again after a failure, and has what was pinned.
    get.mockResolvedValue(answer([row("m4"), row("m1"), row("m2"), row("m3")]));
    send.mockResolvedValueOnce(null);
    expect(await pins.pin(message("m2"), false)).toBe("offline");
    expect(shown(pins)).toEqual(["m4", "m1", "m2", "m3"]);
    send.mockRejectedValueOnce(new Error("closed"));
    expect(await pins.pin(message("m2"), false)).toBe("offline");
    expect(shown(pins)).toEqual(["m4", "m1", "m2", "m3"]);

    const full = "409: PIN_LIMIT_REACHED: a chat can hold 50 pinned messages.";
    send.mockResolvedValueOnce({ ok: false, code: "BACKEND_ERROR", message: full });
    expect(await pins.pin(message("m5"), true)).toBe("full");
    expect(shown(pins)).not.toContain("m5");
});

test("what others do is heard, only for a chat that is on the screen", async () => {
    const { pins, get } = use(answer([row("m1")]), answer([row("m2"), row("m1")]));
    pins.watch("c1");
    await settle();
    pins.onEvent("message_pin.added", { channelId: "c2", messageId: "m9" });
    await settle();
    expect(get).toHaveBeenCalledTimes(1);
    pins.onEvent("message_pin.added", { channelId: "c1", messageId: "m2" });
    await settle();
    expect(shown(pins)).toEqual(["m2", "m1"]);
    pins.onEvent("message.updated", message("m1", { bodyText: "new" }));
    expect(pins.get("c1")!.list[1]!.message.bodyText).toBe("new");
    pins.onEvent("message.deleted", { channelId: "c1", id: "m2" });
    pins.onEvent("messages.deleted", { channelId: "c1", messageIds: ["m1"] });
    expect(shown(pins)).toEqual([]);
});

test("a message that is deleted while its chat is closed does not stay in the kept list", async () => {
    const { pins, kept } = use(answer([row("m1"), row("m2")]));
    const over = pins.watch("c1");
    await settle();
    over();
    expect(kept.get("chat-pins:c1")).toContain("Text m1");
    pins.onEvent("message.deleted", { channelId: "c1", id: "m1" });
    await settle();
    expect(kept.get("chat-pins:c1")).not.toContain("Text m1");
    expect(kept.get("chat-pins:c1")).toContain("Text m2");
});

test("a reply is not pinned, also not one that is in the chat as well", () => {
    expect(canPin(message("m1"))).toBe(true);
    expect(canPin(message("m1", { isThreadReply: true, alsoInChannel: true }))).toBe(false);
    expect(canPin(message("m1", { deletedAt: TIME }))).toBe(false);
});

test("the screen: who wrote it, who pinned it, what the plan hides; a tap opens the chat there", async () => {
    use(answer([row("m1"), row("m2", null)], 3));
    await render(<PinnedScreen id="c1" />);
    await settle();
    expect(screen.getByText("Text m1")).toBeOnTheScreen();
    expect(screen.getByText("Pinned by Clara")).toBeOnTheScreen();
    expect(screen.getByText("Pinned by a deleted account")).toBeOnTheScreen();
    expect(screen.getByText("3 older pinned messages are hidden.")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: /Text m1/ }));
    expect(router.push).toHaveBeenCalledWith("/chat/c1?messageId=m1");
});

test("what a blocked person wrote is not shown, as in the chat; a tap opens it there", async () => {
    use(answer([row("m1", "Clara", { channelKind: 2 }), row("m2", "Ben", mine)]));
    const { safety } = await safetyOf({ blocked: [["ben", "Ben"]] });
    Object.assign(mockData, { safety });
    await render(<PinnedScreen id="c1" />);
    await settle();
    expect(screen.queryByText("Text m1")).toBeNull();
    expect(screen.getByText("Message from Ben")).toBeOnTheScreen();
    // Somebody else's stays, also when the blocked person pinned it.
    expect(screen.getByText("Text m2")).toBeOnTheScreen();
    expect(screen.getByText("Pinned by Ben")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: /Message from Ben/ }));
    expect(router.push).toHaveBeenCalledWith("/chat/c1?messageId=m1");
    await act(async () => void (await safety.unblock("ben")));
    expect(screen.getByText("Text m1")).toBeOnTheScreen();
    safety.stop();
});

test("in a direct chat the pins from before a block stay as they are", async () => {
    use(answer([row("m1", "Clara", { channelKind: 1 })]));
    const { safety } = await safetyOf({ blocked: [["ben", "Ben"]] });
    Object.assign(mockData, { safety });
    await render(<PinnedScreen id="c1" />);
    await settle();
    expect(screen.getByText("Text m1")).toBeOnTheScreen();
    safety.stop();
});

test("unpin from the list; when it does not work the row comes back and it is said why", async () => {
    const { send } = use(answer([row("m1")]));
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await render(<PinnedScreen id="c1" />);
    await settle();
    send.mockResolvedValueOnce({ ok: false });
    const unpin = () =>
        fireEvent(screen.getByRole("button", { name: /Text m1/ }), "accessibilityAction", {
            nativeEvent: { actionName: "unpin" },
        });
    await unpin();
    await settle();
    expect(alert).toHaveBeenCalledWith("That didn’t work", expect.any(String));
    expect(screen.getByText("Text m1")).toBeOnTheScreen();
    send.mockImplementationOnce(async () => ({ ok: true }));
    await unpin();
    expect(screen.queryByText("Text m1")).toBeNull();
    expect(screen.getByText("No pinned messages")).toBeOnTheScreen();
});

test("a first read that fails can be tried again", async () => {
    use(new ApiError("offline"), answer([row("m1")]));
    await render(<PinnedScreen id="c1" />);
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(screen.getByText("Text m1")).toBeOnTheScreen();
});

test("the chat's page leads to them, with how many there are", async () => {
    use(answer([row("m1"), row("m2")]));
    const profile = { kind: 2, title: "Design", members: [], projectId: null, ownerId: "" };
    mockData.chatProfiles = {
        onChange: () => () => {},
        kept: async () => profile,
        load: async () => profile,
        hiddenAfter: async () => null,
    };
    await render(<ChatProfileScreen id="c1" />);
    await settle();
    await fireEvent.press(screen.getByRole("button", { name: "Pinned messages, 2" }));
    expect(router.push).toHaveBeenCalledWith("/chat/c1/pinned");
});
