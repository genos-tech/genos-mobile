import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { LinkedMessage } from "@/features/links/linked-message";
import { useDataState } from "@/features/data/data";
import type { Linked } from "@shared/linked";

const mockRouter = { replace: jest.fn() };
jest.mock("expo-router", () => ({
    router: { replace: (path: string) => mockRouter.replace(path) },
    Stack: { Screen: () => null },
}));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn() }));
jest.mock("@/features/chats/use-chats", () => ({ useChat: () => null }));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({ status: "signed-in", account: { userId: "me" } }),
}));

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))));

const linked = jest.fn<Promise<Linked | null>, unknown[]>();
const data = { status: "ready", data: { linked } };

beforeEach(() => {
    jest.mocked(useDataState).mockReturnValue(data as never);
});

test.each([
    [{ rootId: null, messageId: "m5" }, "/chat/c1?messageId=m5"],
    [{ rootId: "r1", messageId: "m5" }, "/chat/c1/thread/r1?messageId=m5"],
    [{ rootId: "r1", messageId: null }, "/chat/c1/thread/r1"],
])("what was found takes the screen's place: %j", async (place, path) => {
    linked.mockResolvedValue(place);
    await render(<LinkedMessage id="c1" messageId="5" />);
    await settle();
    expect(linked).toHaveBeenCalledWith("c1", { threadId: undefined, messageId: "5" });
    expect(mockRouter.replace).toHaveBeenCalledWith(path);
});

test("a message that is gone: one line, and the way to the chat", async () => {
    linked.mockResolvedValue(null);
    await render(<LinkedMessage id="c1" messageId="5" />);
    await settle();
    expect(screen.getByText("This message isn’t available any more.")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Newest messages" }));
    expect(mockRouter.replace).toHaveBeenCalledWith("/chat/c1");
});

test("without an answer it can be tried again", async () => {
    linked.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({
        rootId: null,
        messageId: "m5",
    });
    jest.spyOn(console, "warn").mockImplementation(() => {});
    await render(<LinkedMessage id="c1" messageId="5" />);
    await settle();
    expect(screen.getByText("Couldn’t load this message")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(mockRouter.replace).toHaveBeenCalledWith("/chat/c1?messageId=m5");
});
