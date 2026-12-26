/**
 * Where the picture of each person of the team is. Messages and chats name their own, but a task or
 * a comment only says who it is, so this is asked for once and kept on the device. Only the address
 * of a picture is kept: the file itself is fetched by the file store, like any picture.
 */
import type { Api } from "./api";

/** As many as the server gives in one answer. */
const PAGE = "100";
/** A server that never says "no more" is stopped here. */
const MOST_PAGES = 100;
/** Not asked again sooner than this, however often the connection comes back. */
const FRESH_MS = 30 * 60 * 1000;
const KEY = "pictures:people";

export interface ProfilePicturesStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

export type ProfilePictures = ReturnType<typeof createProfilePictures>;

export function createProfilePictures(options: {
    store: ProfilePicturesStore;
    /** Null in a build with no servers. */
    api: Api | null;
    teamId: string;
    now?: () => number;
    onError?: (error: unknown) => void;
}) {
    const { store, api, teamId, now = Date.now, onError = () => {} } = options;
    let people = new Map<string, string>();
    let asked: number | null = null;
    let stopped = false;
    const listeners = new Set<() => void>();

    function publish(next: Map<string, string>) {
        people = next;
        listeners.forEach((listener) => listener());
    }

    async function fetchAll(from: Api): Promise<Map<string, string>> {
        const found = new Map<string, string>();
        let cursor: string | undefined;
        for (let page = 0; page < MOST_PAGES; page += 1) {
            const answer = await from.get<{
                data?: { members?: unknown };
                has_more?: unknown;
                next_cursor?: unknown;
            }>("/api/v2/team/getTeamMembers/", { team_id: teamId, limit: PAGE, cursor });
            const members = answer?.data?.members;
            if (!Array.isArray(members)) throw new Error("not a list of people");
            for (const row of members as ({
                userId?: unknown;
                avatarImgPath?: unknown;
            } | null)[]) {
                // "" for one without a picture: an old message may still name the one they had.
                if (typeof row?.userId === "string") {
                    found.set(row.userId, String(row.avatarImgPath || ""));
                }
            }
            if (answer.has_more !== true || typeof answer.next_cursor !== "string") break;
            cursor = answer.next_cursor;
        }
        return found;
    }

    return {
        /** "" when the person has none, null when the list does not have them. */
        of: (userId: string): string | null => people.get(userId) ?? null,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** What was kept the last time. */
        async open() {
            try {
                const kept = await store.mark(KEY);
                if (kept) publish(new Map(JSON.parse(kept) as [string, string][]));
            } catch (error) {
                onError(error);
            }
        },

        async refresh() {
            if (!api || stopped || (asked !== null && now() - asked < FRESH_MS)) return;
            asked = now();
            try {
                const found = await fetchAll(api);
                if (stopped) return;
                publish(found);
                await store.setMark(KEY, JSON.stringify([...found]));
            } catch (error) {
                // What was kept stays, and the next connection asks again.
                asked = null;
                onError(error);
            }
        },

        stop() {
            stopped = true;
        },
    };
}
