import { connectSocket } from "@/platform/socket";

const mockSocket = { emit: jest.fn(), on: jest.fn(), onAny: jest.fn(), timeout: jest.fn() };
jest.mock("socket.io-client", () => ({ io: () => mockSocket }));

test("what needs no answer is sent without asking for one", () => {
    const socket = connectSocket("https://live.example.test", { userId: "u1", teamId: "t1" }, "a");
    socket.send("presence.ping", {});
    // No callback and no time limit: nothing can fail or run out.
    expect(mockSocket.emit.mock.calls).toEqual([["presence.ping", {}]]);
    expect(mockSocket.timeout).not.toHaveBeenCalled();
});
