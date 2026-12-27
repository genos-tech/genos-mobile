/**
 * Huddles, the calls inside a chat: which run now, who is calling this person, and which calls were
 * missed. The same rules as the web app's `liveHuddles.ts` and `ringing.ts`, so that both say one
 * thing.
 *
 * The server is asked at each connection; in between the live events keep the list right. An event
 * names everybody who is in the huddle, so the last one wins. A server that has no huddles, or has
 * them off for this person, answers 404: then nothing of this is shown at all.
 */
import { type Api, ApiError } from "./api";
import { readThings, type SharedThing, type Thing } from "./huddle-things";

declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

/** `id` is the person's place in this huddle: the media server knows them by it only. */
export interface HuddlePerson {
    id: string;
    userId: string;
}

export interface LiveHuddle {
    huddleId: string;
    channelId: string;
    participants: readonly HuddlePerson[];
    /** 1 is a direct chat. */
    channelKind?: number;
    /** In the server's list only. */
    maxParticipants?: number;
    /** In the server's list only: since it started, by the server's clock. */
    ageSeconds?: number;
}

/** Somebody calls this person, or did and got no answer. */
export interface Ring {
    huddleId: string;
    channelId: string;
    callerId: string;
    state: "ringing" | "missed";
    /** It is in a direct chat. Else somebody in a running huddle calls this person into it. */
    direct: boolean;
    /** The huddle still runs, so it can still be joined. */
    live: boolean;
    /** Seen and not felt: the same person called again and again. */
    quiet: boolean;
}

export interface HuddlesState {
    /** False while the server has no huddles for this person, and until it has said so. */
    on: boolean;
    byChannel: ReadonlyMap<string, LiveHuddle>;
    rings: readonly Ring[];
}

export interface JoinAnswer {
    huddle: LiveHuddle;
    /** This person's own place in the huddle. */
    participantId: string;
    url: string;
    token: string;
}

export type RefusalCode =
    | "full"
    | "unavailable"
    | "minutesUsed"
    | "myMinutesUsed"
    | "starterMinutesUsed"
    | "onlyJoin"
    | "notInPlan"
    | "ended"
    | "demo"
    | "selfChat"
    | "archived"
    | "notInChat"
    | "tooManyTries"
    | "unreachable"
    | "failed";

/** A join that the server refused, or that never reached it. */
export class HuddleRefused extends Error {
    override name = "HuddleRefused";
    constructor(readonly code: RefusalCode) {
        super(`Huddle refused: ${code}`);
    }
}

const CODES: Record<string, RefusalCode> = {
    huddle_full: "full",
    huddles_unavailable: "unavailable",
    huddle_minutes_used: "minutesUsed",
    huddle_total_minutes_used: "minutesUsed",
    huddle_my_minutes_used: "myMinutesUsed",
    huddle_starter_minutes_used: "starterMinutesUsed",
    huddle_only_join: "onlyJoin",
    huddle_not_in_plan: "notInPlan",
    huddle_ended: "ended",
    huddle_demo: "demo",
    huddle_too_many_connections: "tooManyTries",
    archived: "archived",
};

export function refusalOf(error: unknown): HuddleRefused {
    if (error instanceof HuddleRefused) return error;
    if (!(error instanceof ApiError)) return new HuddleRefused("failed");
    const known = error.code ? CODES[error.code] : undefined;
    if (known) return new HuddleRefused(known);
    if (error.kind === "offline") return new HuddleRefused("unreachable");
    if (error.kind === "not-found") return new HuddleRefused("notInChat");
    if (error.status === 409) return new HuddleRefused("archived");
    // The one thing about the chat itself that the server says no to.
    if (error.status === 400) return new HuddleRefused("selfChat");
    if (error.status === 429) return new HuddleRefused("tooManyTries");
    if (error.status === 503) return new HuddleRefused("unavailable");
    if ((error.status ?? 0) >= 502) return new HuddleRefused("unreachable");
    return new HuddleRefused("failed");
}

/** A call rings this long. The server holds its notification as long. */
export const RING_MS = 30_000;
const DIRECT = 1;
/** A server without huddles is not asked again at every connection. */
const OFF_FOR_MS = 10 * 60_000;
const LIVE_PATH = "/api/v3/huddles/live/";

const NOTHING: HuddlesState = { on: false, byChannel: new Map(), rings: [] };

type Row = Record<string, unknown>;
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const number = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isFinite(value) ? value : undefined;
const rows = (value: unknown): Row[] =>
    Array.isArray(value) ? value.filter((row) => row && typeof row === "object") : [];
const ids = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((id) => typeof id === "string") : [];

/** What the server or an event says of a huddle, or null when it is not one. */
export function readHuddle(value: unknown): LiveHuddle | null {
    const row = (value ?? {}) as Row;
    const huddleId = text(row.huddleId);
    const channelId = text(row.channelId);
    if (!huddleId || !channelId) return null;
    return {
        huddleId,
        channelId,
        participants: rows(row.participants)
            .map((one) => ({ id: text(one.id), userId: text(one.userId) }))
            .filter((one) => one.id && one.userId),
        channelKind: number(row.channelKind),
        maxParticipants: number(row.maxParticipants),
        ageSeconds: number(row.ageSeconds),
    };
}

/** What the server is asked. */
export interface HuddleServer {
    live(): Promise<unknown>;
    join(channelId: string): Promise<JoinAnswer>;
    /** The ten minutes alone start again. */
    stay(huddleId: string): Promise<void>;
    dismiss(huddleId: string): Promise<void>;
    /** The members of the chat who are not in the call and can be rung into it. */
    ringable(huddleId: string): Promise<string[]>;
    ring(huddleId: string, userId: string): Promise<void>;
    /** The tasks and notes on the call. */
    things(huddleId: string): Promise<SharedThing[]>;
    putOn(huddleId: string, thing: Thing): Promise<void>;
    takeOff(huddleId: string, thing: Thing): Promise<void>;
}

export function createHuddleServer(
    api: Pick<Api, "get" | "post" | "delete">,
    /** This installation: the server sends it no notification about what was just done on it. */
    deviceId: () => Promise<string>
): HuddleServer {
    const id = () => deviceId().catch(() => "");
    return {
        live: () => api.get(LIVE_PATH),
        async join(channelId) {
            const answer = await api
                .post<Row>(`/api/v3/channels/${encodeURIComponent(channelId)}/huddle/join/`, {
                    deviceId: await id(),
                })
                .catch((error: unknown) => {
                    throw refusalOf(error);
                });
            const huddle = readHuddle(answer?.huddle);
            const url = text(answer?.url);
            const token = text(answer?.token);
            if (!huddle || !token || !/^wss?:\/\//.test(url)) throw new HuddleRefused("failed");
            return { huddle, participantId: text(answer.participantId), url, token };
        },
        stay: (huddleId) => api.post(`/api/v3/huddles/${huddleId}/stay/`, {}),
        dismiss: async (huddleId) =>
            api.post(`/api/v3/huddles/${huddleId}/dismiss/`, { deviceId: await id() }),
        ringable: async (huddleId) =>
            ids((await api.get<Row>(`/api/v3/huddles/${huddleId}/ring/`))?.people),
        ring: (huddleId, userId) => api.post(`/api/v3/huddles/${huddleId}/ring/`, { userId }),
        things: async (huddleId) =>
            readThings(await api.get(`/api/v3/huddles/${huddleId}/together/`)),
        putOn: (huddleId, thing) => api.post(`/api/v3/huddles/${huddleId}/together/`, thing),
        takeOff: (huddleId, thing) =>
            api.delete(`/api/v3/huddles/${huddleId}/together/`, {}, thing),
    };
}

export type Huddles = ReturnType<typeof createHuddles>;

export function createHuddles(options: {
    server: Pick<HuddleServer, "live" | "dismiss">;
    userId: string;
    /** People this person blocked: they cannot call. */
    blocked: () => ReadonlySet<string>;
    now?: () => number;
    onError?: (error: unknown) => void;
}) {
    const { server, userId, blocked, now = Date.now, onError = () => {} } = options;
    let state: HuddlesState = NOTHING;
    let offUntil = 0;
    let running: Promise<void> | null = null;
    let askAgain = false;
    let stopped = false;
    /** Chats that an event named while the list was on its way: the event is newer. */
    let named: Set<string> | null = null;
    /** Huddles known to be over: a late event, or a lost connection, does not bring one back. */
    const over = new Set<string>();
    /** Huddles that do not ring here (again): answered, declined, closed. */
    const done = new Set<string>();
    const quiet = new Set<string>();
    /** Each call into a running huddle rings once, though every list names it while it lasts. */
    const heard = new Set<string>();
    const timers = new Map<string, number>();
    const listeners = new Set<() => void>();

    function set(change: Partial<HuddlesState>) {
        state = { ...state, ...change };
        listeners.forEach((listener) => listener());
    }
    const isIn = (huddle: LiveHuddle) => huddle.participants.some((one) => one.userId === userId);
    const ringOf = (huddleId: string) => state.rings.find((ring) => ring.huddleId === huddleId);

    function quieten(huddleId: string) {
        clearTimeout(timers.get(huddleId));
        timers.delete(huddleId);
    }
    function drop(huddleId: string) {
        quieten(huddleId);
        if (ringOf(huddleId)) {
            set({ rings: state.rings.filter((ring) => ring.huddleId !== huddleId) });
        }
    }
    const change = (huddleId: string, what: Partial<Ring>) =>
        set({
            rings: state.rings.map((ring) =>
                ring.huddleId === huddleId ? { ...ring, ...what } : ring
            ),
        });
    /** One for each chat: a new call takes the place of what was said about an older one. */
    function add(ring: Ring, until: number) {
        const others = state.rings.filter((one) => one.channelId !== ring.channelId);
        for (const one of state.rings) if (one.channelId === ring.channelId) quieten(one.huddleId);
        set({ rings: [ring, ...others] });
        if (ring.state !== "ringing") return;
        timers.set(
            ring.huddleId,
            setTimeout(() => change(ring.huddleId, { state: "missed" }), until - now())
        );
    }

    /** A huddle that this person is not in. Only one in a direct chat calls somebody. */
    function offer(huddle: LiveHuddle, ageMs: number) {
        const { huddleId, channelId, channelKind, participants } = huddle;
        const callerId = participants[0]?.userId;
        if (!callerId || done.has(huddleId) || ringOf(huddleId)) return;
        if (isIn(huddle)) return void done.add(huddleId);
        if (channelKind !== DIRECT || blocked().has(callerId)) return;
        const until = now() + RING_MS - ageMs;
        const state = until > now() ? "ringing" : "missed";
        const isQuiet = quiet.has(huddleId);
        add(
            {
                huddleId,
                channelId,
                callerId,
                state,
                direct: true,
                live: true,
                quiet: isQuiet,
            },
            until
        );
    }

    /** Somebody in the huddle calls this person in: it rings whatever it was to them before. */
    function offerRing(row: Row, byId: Map<string, LiveHuddle>) {
        const huddle = byId.get(text(row.huddleId));
        const ringId = text(row.ringId);
        const callerId = text(row.callerId);
        const until = now() + RING_MS - (number(row.ageSeconds) ?? 0) * 1000;
        if (!huddle || !ringId || heard.has(ringId) || until <= now()) return;
        heard.add(ringId);
        if (isIn(huddle) || blocked().has(callerId)) return;
        done.delete(huddle.huddleId);
        drop(huddle.huddleId);
        add(
            {
                huddleId: huddle.huddleId,
                channelId: huddle.channelId,
                callerId,
                state: "ringing",
                direct: huddle.channelKind === DIRECT,
                live: true,
                quiet: row.quiet === true,
            },
            until
        );
    }

    /** Answered on any device: over. Everybody gone: missed. */
    function follow() {
        for (const ring of state.rings) {
            const huddle = state.byChannel.get(ring.channelId);
            const runs = huddle?.huddleId === ring.huddleId;
            if (runs && isIn(huddle)) {
                done.add(ring.huddleId);
                drop(ring.huddleId);
            } else if (!runs && ring.live) {
                quieten(ring.huddleId);
                change(ring.huddleId, { state: "missed", live: false });
            }
        }
    }

    function put(channelId: string, huddle: LiveHuddle | null) {
        named?.add(channelId);
        const byChannel = new Map(state.byChannel);
        if (huddle) byChannel.set(channelId, huddle);
        else byChannel.delete(channelId);
        set({ byChannel });
        follow();
    }

    function hear(answer: Row, events: Set<string>) {
        const huddles = rows(answer.huddles).map(readHuddle);
        const next = new Map<string, LiveHuddle>();
        for (const huddle of huddles) {
            if (huddle?.participants.length && !over.has(huddle.huddleId)) {
                next.set(huddle.channelId, huddle);
            }
        }
        for (const channelId of events) {
            const newer = state.byChannel.get(channelId);
            const listed = next.get(channelId);
            if (!newer) next.delete(channelId);
            // An event does not say how many fit, nor since when it runs.
            else if (listed?.huddleId === newer.huddleId) {
                next.set(channelId, { ...listed, participants: newer.participants });
            } else next.set(channelId, newer);
        }
        for (const huddleId of ids(answer.dismissed)) {
            done.add(huddleId);
            drop(huddleId);
        }
        ids(answer.quiet).forEach((huddleId) => quiet.add(huddleId));
        set({ on: true, byChannel: next });
        follow();
        for (const huddle of next.values()) {
            if (huddle.ageSeconds !== undefined) offer(huddle, huddle.ageSeconds * 1000);
        }
        const byId = new Map([...next.values()].map((huddle) => [huddle.huddleId, huddle]));
        rows(answer.rings).forEach((row) => offerRing(row, byId));
        // Oldest first, so that the newest one of a chat is the one that stays.
        for (const row of rows(answer.missed).reverse()) {
            const huddleId = text(row.huddleId);
            const channelId = text(row.channelId);
            const callerId = text(row.callerId);
            if (!huddleId || !channelId || done.has(huddleId) || ringOf(huddleId)) continue;
            if (blocked().has(callerId)) continue;
            if (state.rings.some((ring) => ring.channelId === channelId && ring.live)) continue;
            add(
                {
                    huddleId,
                    channelId,
                    callerId,
                    state: "missed",
                    direct: true,
                    live: false,
                    quiet: false,
                },
                0
            );
        }
    }

    async function read() {
        const events = new Set<string>();
        named = events;
        try {
            const answer = await server.live();
            if (!stopped) hear((answer ?? {}) as Row, events);
        } catch (error) {
            if (stopped) return;
            if (error instanceof ApiError && error.kind === "not-found") {
                offUntil = now() + OFF_FOR_MS;
                timers.forEach((timer) => clearTimeout(timer));
                timers.clear();
                if (state.on || state.rings.length) set(NOTHING);
                return;
            }
            // What is shown stays; the next connection asks again.
            onError(error);
        } finally {
            if (named === events) named = null;
        }
    }

    /** Asks the server. Asked for while it is on its way, it is asked once more after it. */
    function refresh(): Promise<void> {
        if (stopped || now() < offUntil) return Promise.resolve();
        if (running) {
            askAgain = true;
            return running;
        }
        running = (async () => {
            do {
                askAgain = false;
                await read();
            } while (askAgain && !stopped && now() >= offUntil);
        })().finally(() => {
            running = null;
        });
        return running;
    }

    /** Everybody who is in it now. */
    function note(huddle: LiveHuddle) {
        if (over.has(huddle.huddleId)) return;
        const known = state.byChannel.get(huddle.channelId);
        if (!huddle.participants.length) {
            // An older huddle's last word does not touch the one that runs.
            if (known?.huddleId === huddle.huddleId) put(huddle.channelId, null);
            return;
        }
        put(huddle.channelId, {
            ...huddle,
            maxParticipants: huddle.maxParticipants ?? known?.maxParticipants,
        });
    }

    return {
        get: () => state,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        refresh,
        note,
        onEvent(name: string, payload: unknown) {
            if (stopped) return;
            if (name === "huddle.ring") {
                // Who calls, and whether quietly, only the server's list says.
                void refresh();
            } else if (name === "huddle.dismissed") {
                const huddleId = text(((payload ?? {}) as Row).huddleId);
                if (!huddleId) return;
                done.add(huddleId);
                drop(huddleId);
            } else if (name === "huddle.started" || name === "huddle.updated") {
                const huddle = readHuddle(payload);
                if (!huddle) return;
                note(huddle);
                const forMe =
                    name === "huddle.started" && huddle.channelKind === DIRECT && !isIn(huddle);
                // The list says too whether it is a quiet one, so the call waits for its answer.
                if (forMe) void refresh();
            } else if (name === "huddle.ended") {
                const huddle = readHuddle(payload);
                if (!huddle) return;
                over.add(huddle.huddleId);
                if (state.byChannel.get(huddle.channelId)?.huddleId === huddle.huddleId) {
                    put(huddle.channelId, null);
                } else named?.add(huddle.channelId);
            }
        },
        /** This person left: their picture goes at once, the server's own word follows. */
        left(channelId: string) {
            const known = state.byChannel.get(channelId);
            if (!known) return;
            const participants = known.participants.filter((one) => one.userId !== userId);
            note({ ...known, participants });
        },
        isOver: (huddleId: string) => over.has(huddleId),
        /** Over on this device: it was joined. */
        answered(huddleId: string) {
            done.add(huddleId);
            drop(huddleId);
        },
        /** "Not now", or a missed one was put away. The person's other devices are told. */
        dismiss(huddleId: string) {
            done.add(huddleId);
            drop(huddleId);
            // Not told: it shows again at the next start, which does no harm.
            void server.dismiss(huddleId).catch(onError);
        },
        stop() {
            stopped = true;
            timers.forEach((timer) => clearTimeout(timer));
            timers.clear();
            listeners.clear();
        },
    };
}
