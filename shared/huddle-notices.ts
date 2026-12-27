/**
 * Whether the person is told of huddles: two switches of their notification settings, which count
 * on all their devices. The server sends no notification for one that is off.
 */
import type { Api } from "./api";
import { createTurns } from "./in-turn";

const PREFERENCES = "/api/v2/user/notification-preferences/";
const KEYS = { ring: "huddle_ring", start: "huddle_start" } as const;
export type NoticeKey = keyof typeof KEYS;

export interface Notices {
    /** All notifications are off, or those of chats: then neither comes. */
    off: boolean;
    ring: boolean;
    start: boolean;
}

export interface NoticeServer {
    read: () => Promise<unknown>;
    write: (settings: Record<string, unknown>) => Promise<unknown>;
}

export const createNoticeServer = (api: Pick<Api, "get" | "put">): NoticeServer => ({
    read: () => api.get<unknown>(PREFERENCES),
    write: (settings) => api.put<unknown>(PREFERENCES, { category_settings: settings }),
});

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw =>
    typeof value === "object" && value !== null && !Array.isArray(value);

/** Null: not an answer that can be understood. */
function settingsOf(answer: unknown): Raw | null {
    return isObject(answer) && isObject(answer.category_settings)
        ? answer.category_settings
        : null;
}

export function createHuddleNotices(server: NoticeServer | null) {
    const inTurn = createTurns();
    let value: Notices | null = null;
    /** Goes up with each change made here: an answer asked for before one is from before it. */
    let made = 0;
    const listeners = new Set<() => void>();
    const show = (next: Notices | null) => {
        value = next;
        listeners.forEach((listener) => listener());
    };
    function heard(answer: unknown): boolean {
        const settings = settingsOf(answer);
        if (!settings) return false;
        const { master_enabled, enable_chats } = answer as Raw;
        show({
            off: master_enabled === false || enable_chats === false,
            ring: settings[KEYS.ring] !== false,
            start: settings[KEYS.start] !== false,
        });
        return true;
    }

    return {
        /** Null: not known yet. */
        get: () => value,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        /** The settings came with something else that was asked for. */
        heard,
        /** False when they did not come. */
        async refresh(): Promise<boolean> {
            const before = made;
            try {
                const answer = await server?.read();
                return before !== made || heard(answer);
            } catch {
                return false;
            }
        },
        /**
         * The server keeps all these switches as one object, so it is read right before it is
         * changed, and the others go back as they came. False: it was not kept.
         */
        set(key: NoticeKey, on: boolean): Promise<boolean> {
            const mark = (is: boolean) => {
                made += 1;
                if (value) show({ ...value, [key]: is });
            };
            mark(on);
            return inTurn("notices", async () => {
                try {
                    const settings = settingsOf(await server?.read());
                    // Never written over when it cannot be understood.
                    if (!settings) throw new Error("not settings");
                    await server!.write({ ...settings, [KEYS[key]]: on });
                    mark(on);
                    return true;
                } catch {
                    mark(!on);
                    return false;
                }
            });
        },
    };
}
export type HuddleNotices = ReturnType<typeof createHuddleNotices>;
