import type { PatchApi } from "@shared/api";
import { createZoneReport } from "@shared/time-zone";

function server(stored: string) {
    const calls: string[] = [];
    const state = { stored, up: true };
    const answer = async (call: string) => {
        if (!state.up) throw new Error("offline");
        calls.push(call);
    };
    const api = {
        async get() {
            await answer("GET");
            return { timezone: state.stored };
        },
        async patch(_path: string, body: unknown) {
            const { timezone } = body as { timezone: string };
            await answer(`PATCH ${timezone}`);
            state.stored = timezone;
            return { timezone };
        },
    } as unknown as PatchApi;
    return { api, calls, state };
}

test("the phone's time zone is sent when the server has another, once", async () => {
    const { api, calls } = server("");
    const report = createZoneReport(() => "Asia/Tokyo");
    await report("me", api);
    await report("me", api);
    expect(calls).toEqual(["GET", "PATCH Asia/Tokyo"]);
});

test("nothing is written when the server has it", async () => {
    const { api, calls } = server("Asia/Tokyo");
    await createZoneReport(() => "Asia/Tokyo")("me", api);
    expect(calls).toEqual(["GET"]);
});

test("another account is told of too, and one with no zone is not asked about", async () => {
    const { api, calls } = server("Asia/Tokyo");
    const report = createZoneReport(() => "Asia/Tokyo");
    await report("me", api);
    await report("other", api);
    await createZoneReport(() => null)("me", api);
    expect(calls).toEqual(["GET", "GET"]);
});

test("without an answer it is tried again the next time", async () => {
    const { api, calls, state } = server("Europe/Paris");
    const report = createZoneReport(() => "Asia/Tokyo");
    state.up = false;
    await expect(report("me", api)).rejects.toThrow("offline");
    state.up = true;
    await report("me", api);
    expect(calls).toEqual(["GET", "PATCH Asia/Tokyo"]);
});
