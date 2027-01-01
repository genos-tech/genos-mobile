import { createGroupTags, readGroupTags } from "@shared/group-tags";

const ANSWER = {
    tags: [
        { tagId: 1, name: "design", color: "#8e23ff", textColor: "#ffffff" },
        { tagId: 2, name: "clients", color: "#0044c2", textColor: "#ffffff" },
    ],
    assignments: { a: [2, 1], b: [9], c: [] },
};

function storeOf(kept: Record<string, string> = {}) {
    return {
        mark: async (key: string) => kept[key] ?? null,
        setMark: async (key: string, value: string) => void (kept[key] = value),
    };
}

it("reads each chat's tags in their order, and leaves out a chat with none", () => {
    expect(readGroupTags(ANSWER)).toEqual({
        a: [
            { name: "clients", color: "#0044c2", textColor: "#ffffff" },
            { name: "design", color: "#8e23ff", textColor: "#ffffff" },
        ],
    });
    expect(readGroupTags(null)).toEqual({});
});

it("keeps what was read, also when the server does not answer later", async () => {
    const store = storeOf();
    const get = jest
        .fn()
        .mockResolvedValueOnce(ANSWER)
        .mockRejectedValueOnce(new Error("offline"));
    const first = createGroupTags({ store, api: { get } as never });
    const told = jest.fn();
    first.subscribe(told);
    await first.refresh();
    await first.refresh();
    expect(Object.keys(first.get())).toEqual(["a"]);
    expect(told).toHaveBeenCalledTimes(1);

    const again = createGroupTags({ store, api: null });
    await again.open();
    expect(again.get()).toEqual(first.get());
});
