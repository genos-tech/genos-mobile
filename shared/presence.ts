/**
 * Who is online. genos-sockets passes on `presence.changed` each time a person's app reports in,
 * about once a minute. A person not heard from for a while counts as gone.
 *
 * Oneself is not waited for: the app's own connection says it (`withSelf`).
 */
// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

/** One report a minute, and room for a late one. */
const HEARD_FOR_MS = 90_000;
/** After this long on a connection, everybody who is here has reported in. */
const SETTLED_MS = 70_000;

/** The others as heard, and oneself: here, unless one chose to appear offline. */
export function withSelf(
    heard: ReadonlySet<string>,
    me: string,
    hidden: boolean
): ReadonlySet<string> {
    if (!me || heard.has(me) !== hidden) return heard;
    const all = new Set(heard);
    if (hidden) all.delete(me);
    else all.add(me);
    return all;
}

export function createPresence(options: { now?: () => number } = {}) {
    const { now = Date.now } = options;
    /** Until when each person counts as online. */
    const until = new Map<string, number>();
    let online: ReadonlySet<string> = new Set();
    const listeners = new Set<() => void>();
    let timer: number | undefined;
    let stopped = false;
    /** Connected long enough that somebody not heard from is offline. */
    let settled = false;
    let settling: number | undefined;

    function settle(next: boolean) {
        if (settled === next) return;
        settled = next;
        listeners.forEach((listener) => listener());
    }

    /** Tells the screens only when somebody came or went, not at every report. */
    function update() {
        clearTimeout(timer);
        timer = undefined;
        const at = now();
        for (const [userId, end] of until) if (end <= at) until.delete(userId);
        if (until.size) timer = setTimeout(update, Math.min(...until.values()) - at);
        if (until.size === online.size && [...until.keys()].every((id) => online.has(id))) return;
        online = new Set(until.keys());
        listeners.forEach((listener) => listener());
    }

    return {
        get: (): ReadonlySet<string> => online,

        /** Whether "not online" may be said of somebody. */
        settled: (): boolean => settled,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        onEvent(name: string, payload: unknown) {
            if (name !== "presence.changed" || stopped) return;
            const { userId, status } = (payload ?? {}) as { userId?: unknown; status?: unknown };
            if (typeof userId !== "string") return;
            if (status === "online") until.set(userId, now() + HEARD_FOR_MS);
            else until.delete(userId);
            update();
        },

        connected(after: number = SETTLED_MS) {
            clearTimeout(settling);
            if (stopped) return;
            if (after) settling = setTimeout(() => settle(true), after);
            else settle(true);
        },

        dropped() {
            clearTimeout(settling);
            settle(false);
        },

        stop() {
            stopped = true;
            clearTimeout(settling);
            settle(false);
            until.clear();
            update();
        },
    };
}

export type Presence = ReturnType<typeof createPresence>;
