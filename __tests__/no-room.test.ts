import { ApiError, createApi } from "@shared/api";
import { noRoomOf } from "@shared/no-room";

const refusedWith = async (status: number, body: unknown) => {
    const api = createApi({
        base: "https://api.example.com",
        send: async () => ({ status, json: async () => body }),
        token: async () => "token",
    });
    return api.post("/x/", {}).then(
        () => null,
        (error: unknown) => error
    );
};

test.each([
    [413, { category: "upload_storage", limit_reached: true }, "full"],
    [413, { category: "upload_storage_deleted", limit_reached: true }, "deleted"],
    [507, { code: "storage_full" }, "server"],
    [413, { category: "upload_size", limit_reached: true }, null],
    [413, "a proxy's page", null],
    [500, { code: "storage_full" }, null],
])("a %s of %o", async (status, body, room) => {
    const error = await refusedWith(status, body);
    expect(error).toBeInstanceOf(ApiError);
    expect(noRoomOf(error)).toBe(room);
});
