/**
 * Tells the server the phone's time zone, as the web app tells it the browser's: what the server
 * writes itself, and "today" there, are in it.
 */
import type { PatchApi } from "./api";

const PATH = "/api/v2/user/preferences/timezone/";

/** `zone`: the device's, such as "Asia/Tokyo". Null when it cannot say. */
export function createZoneReport(zone: () => string | null) {
    /** Told, or being told, in this run of the app. */
    const done = new Set<string>();
    return async (userId: string, api: PatchApi): Promise<void> => {
        const mine = zone();
        if (!mine || done.has(userId)) return;
        done.add(userId);
        try {
            const stored = await api.get<{ timezone?: unknown }>(PATH);
            if (stored.timezone !== mine) await api.patch(PATH, { timezone: mine });
        } catch (error) {
            // Again at the next connection.
            done.delete(userId);
            throw error;
        }
    };
}
