import { askActions } from "@shared/ai-asks";
import { type Api, ApiError } from "@shared/api";
import { asksAi, createChatAsks, NO_CHAT_ASKS, readChatAsks } from "@shared/chat-asks";

const row = (over: object = {}) => ({ ask_id: 7, message_id: "m-1", state: "waiting", ...over });

const server = (get: jest.Mock, post = jest.fn().mockResolvedValue({})) =>
    ({ get, post }) as unknown as Api;

test("reads the person's asks by message, with what came of one", () => {
    const { supported, byMessage } = readChatAsks({
        supported: true,
        asks: [row({ state: "done", done_app: "claude", result: "Fixed." }), { ask_id: 8 }],
    });
    expect(supported).toBe(true);
    expect([...byMessage.keys()]).toEqual(["m-1"]);
    const ask = byMessage.get("m-1")!;
    expect([ask.result, ask.doneApp, askActions(ask)]).toEqual(["Fixed.", "claude", ["again"]]);
});

test("finds the mention wherever it stands", () => {
    const chip = { type: "mention", props: { userId: "00000000-0000-4000-a000-0000000000a1" } };
    expect(asksAi([{ type: "paragraph", content: [chip] }])).toBe(true);
    expect(asksAi([{ type: "paragraph", content: [{ type: "text", text: "@AI app" }] }])).toBe(
        false
    );
});

test("two askers share one request, and a server without the route offers nothing", async () => {
    const get = jest.fn().mockResolvedValue({ supported: true, asks: [row()] });
    const store = createChatAsks({ api: server(get) });
    await Promise.all([store.load("c-1"), store.load("c-1")]);
    expect(get).toHaveBeenCalledTimes(1);
    expect(store.get("c-1").byMessage.get("m-1")?.state).toBe("waiting");

    get.mockRejectedValue(new ApiError("offline"));
    await store.load("c-1");
    expect(store.get("c-1").byMessage.size).toBe(1);
    get.mockRejectedValue(new ApiError("not-found", 404));
    await store.load("c-1");
    expect(store.get("c-1")).toBe(NO_CHAT_ASKS);
});

test("a button posts, then reads the chat again", async () => {
    const get = jest.fn().mockResolvedValue({ supported: true, asks: [] });
    const post = jest.fn().mockResolvedValue({});
    await createChatAsks({ api: server(get, post) }).act("c-1", 7, "cancel");
    expect(post).toHaveBeenCalledWith("/api/v2/task/asks/chat/", {
        channel_id: "c-1",
        ask_id: 7,
        action: "cancel",
    });
    expect(get).toHaveBeenCalledTimes(1);
});
