import { openStream } from "@/platform/http";

const init = { method: "POST", headers: { Authorization: "Bearer a" }, body: "{}" };
const real = global.fetch;
afterEach(() => void (global.fetch = real));

/** The part of a streamed answer that the app uses. */
function answer(pieces: Uint8Array[], then: () => Promise<unknown> = async () => {}) {
    const read = async () => {
        const value = pieces.shift();
        if (value) return { done: false, value };
        await then();
        return { done: true, value: undefined };
    };
    const asked = jest.fn(async (_url: string, _init: RequestInit) => ({
        status: 200,
        headers: new Headers({ "X-Genos-Session": "s1" }),
        json: async () => ({}),
        body: { getReader: () => ({ read }) },
    }));
    global.fetch = asked as unknown as typeof fetch;
    return asked;
}

test("hands on the text as it comes, also when a letter is cut in two", async () => {
    const bytes = new TextEncoder().encode("残り一つ 🎟️");
    const asked = answer([bytes.slice(0, 4), bytes.slice(4, 14), bytes.slice(14)]);
    const stream = openStream("https://api.example.com/x/", init);
    const reply = await stream.reply;
    expect(reply.status).toBe(200);
    expect(reply.header?.("x-genos-session")).toBe("s1");
    const heard: string[] = [];
    await stream.read((text) => heard.push(text));
    expect(heard.join("")).toBe("残り一つ 🎟️");
    expect(heard[0]).toBe("残");
    expect(asked.mock.calls[0]![1]).toMatchObject({ credentials: "omit", redirect: "error" });
});

test("closing it stops the request, and a break is not taken for the end", async () => {
    const asked = answer([], () => Promise.reject(new Error("network")));
    const stream = openStream("https://api.example.com/x/", init);
    await stream.reply;
    await expect(stream.read(() => {})).rejects.toThrow("network");
    stream.close();
    expect(asked.mock.calls[0]![1].signal?.aborted).toBe(true);
});
