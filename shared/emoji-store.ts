/**
 * What the device keeps for emoji: the team's own ones, the quick reactions chosen on the web, and
 * those used of late. All of it works without a connection.
 */
import { quickReactions, readTeamEmoji, type TeamEmoji, usedEmoji } from "./emoji";

/** The catalog is large and changes seldom. */
const FRESH_MS = 10 * 60_000;

const TEAM = "emoji.team";
const QUICK = "emoji.quick";
const RECENT = "emoji.recent";

export interface EmojiStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

export interface EmojiServer {
    team(): Promise<unknown>;
    /** The account's settings, as the web app keeps them. */
    settings(): Promise<unknown>;
}

export interface EmojiState {
    team: TeamEmoji[];
    quick: string[];
    recent: string[];
}

export function createEmoji(options: {
    store: EmojiStore;
    server: EmojiServer | null;
    /** The catalog was read from the server. `pictures`: the version of the built-in ones. */
    onCatalog?: (team: TeamEmoji[], pictures: string | null) => void;
    onError?: (error: unknown) => void;
    now?: () => number;
}) {
    const { store, server, onCatalog, onError = () => {}, now = Date.now } = options;
    let state: EmojiState = { team: [], quick: quickReactions(null), recent: [] };
    const listeners = new Set<() => void>();
    let asked: number | null = null;
    let stopped = false;

    function set(part: Partial<EmojiState>) {
        if (stopped) return;
        state = { ...state, ...part };
        listeners.forEach((listener) => listener());
    }

    function keep(key: string, value: unknown) {
        if (!stopped) void store.setMark(key, JSON.stringify(value)).catch(onError);
    }

    async function read(key: string): Promise<unknown> {
        try {
            return JSON.parse((await store.mark(key)) ?? "null");
        } catch (error) {
            onError(error);
            return null;
        }
    }

    const strings = (value: unknown): string[] =>
        Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : [];

    return {
        get: () => state,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** What is on the device. */
        async open() {
            const [team, quick, recent] = await Promise.all([TEAM, QUICK, RECENT].map(read));
            set({
                team: readTeamEmoji({ teamEmoji: asRows(team) }),
                quick: quickReactions(quick),
                recent: strings(recent),
            });
        },

        /** Asks the server, unless it did a short while ago. Without an answer nothing changes. */
        async refresh() {
            if (!server || stopped || (asked !== null && now() - asked < FRESH_MS)) return;
            asked = now();
            const [team, settings] = await Promise.allSettled([server.team(), server.settings()]);
            if (team.status === "fulfilled") {
                const read = readTeamEmoji(team.value);
                // An answer that is not the catalog must not take away what is kept.
                if (Array.isArray((team.value as { teamEmoji?: unknown } | null)?.teamEmoji)) {
                    set({ team: read });
                    keep(TEAM, read);
                    const { defaultPictures } = team.value as { defaultPictures?: unknown };
                    if (!stopped) {
                        onCatalog?.(
                            read,
                            typeof defaultPictures === "string" ? defaultPictures : null
                        );
                    }
                }
            }
            if (settings.status === "fulfilled") {
                const all = (settings.value as { ui_settings?: unknown } | null)?.ui_settings;
                if (all && typeof all === "object") {
                    const chosen = (all as { quickReactions?: unknown }).quickReactions ?? null;
                    set({ quick: quickReactions(chosen) });
                    keep(QUICK, chosen);
                }
            }
            const failed = [team, settings].find((one) => one.status === "rejected");
            if (failed) {
                // Asked again at the next chance.
                asked = null;
                onError(failed.reason);
            }
        },

        /** It was used: it is offered first from now on. */
        used(value: string) {
            const recent = usedEmoji(state.recent, value);
            set({ recent });
            keep(RECENT, recent);
        },

        stop() {
            stopped = true;
        },
    };
}

export type Emoji = ReturnType<typeof createEmoji>;

/** What is kept, in the shape of the server's answer, so one reader checks both. */
const asRows = (kept: unknown) =>
    Array.isArray(kept)
        ? kept.map((one) => ({ ...(one as object), isDefault: (one as TeamEmoji)?.builtIn }))
        : [];
