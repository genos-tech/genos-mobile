/** Quick capture with the real store and a server that takes everything. */
import { createStore, migrate } from "@/features/offline/store";
import { ApiError } from "@shared/api";
import { type Captured, createCapture } from "@shared/capture";
import type { CaptureServer } from "@shared/capture-server";

import { nodeDatabase } from "./node-database";

export async function testCapture() {
    const db = nodeDatabase();
    await migrate(db);
    const sent: Captured[] = [];
    const link = { up: true, refuse: null as ApiError | null, wait: null as Promise<void> | null };
    let ids = 0;
    const answer = async <T>(value: T): Promise<T> => {
        await link.wait;
        if (!link.up) throw new ApiError("offline");
        return value;
    };
    const server: CaptureServer = {
        reach: () => answer([]),
        async create(item) {
            await answer(null);
            if (link.refuse) throw link.refuse;
            sent.push(item);
            return String(sent.length);
        },
        find: () => answer("none" as const),
        has: () => answer(true),
        remind: () => answer({}),
        remove: () => answer(undefined),
        projects: () =>
            answer([
                { id: 1, name: "Kiosk launch" },
                { id: 2, name: "Museum visits" },
            ]),
        people: () => answer([{ userId: "ben", name: "Ben Okafor" }]),
    };
    const capture = createCapture({
        store: createStore(db),
        server,
        me: { userId: "me", name: "Mika Lund" },
        newId: () => `c${(ids += 1)}`,
        today: () => "2026-12-24",
    });
    await capture.open();
    return { capture, sent, link };
}
