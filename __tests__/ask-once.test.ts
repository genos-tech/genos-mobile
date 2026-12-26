/** @jest-environment node */
import type { Api } from "@shared/api";
import { askOnce } from "@shared/ask-once";

test("asks once for two, and anew for the third, after a while and without an answer", async () => {
    let time = 0;
    const get = jest.fn(async (path: string): Promise<unknown> => path);
    const api = askOnce({ get } as unknown as Api, "/config/", 10_000, () => time);
    expect(await Promise.all([api.get("/config/"), api.get("/config/")])).toHaveLength(2);
    expect(get).toHaveBeenCalledTimes(1);
    await api.get("/config/");
    expect(get).toHaveBeenCalledTimes(2);
    time = 10_000;
    await api.get("/config/");
    expect(get).toHaveBeenCalledTimes(3);
    await api.get("/other/");
    await api.get("/other/");
    expect(get).toHaveBeenCalledTimes(5);

    time = 20_000;
    get.mockRejectedValueOnce(new Error("down"));
    await expect(api.get("/config/")).rejects.toThrow("down");
    expect(await api.get("/config/")).toBe("/config/");
    expect(get).toHaveBeenCalledTimes(7);
});
