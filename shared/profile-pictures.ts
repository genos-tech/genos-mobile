/**
 * What the team's list says of each person: their picture, and what their page shows. Messages and
 * chats name a picture of their own, but a task or a comment only says who it is, so the list is
 * asked for once and kept on the device. Only the address of a picture is kept: the file itself is
 * fetched by the file store, like any picture.
 */
import { type Api, ApiError } from "./api";

/** As many as the server gives in one answer. */
const PAGE = "100";
/** A server that never says "no more" is stopped here. */
const MOST_PAGES = 100;
/** Not asked again sooner than this, however often the connection comes back. */
const FRESH_MS = 30 * 60 * 1000;
const KEY = "team:people";

export interface TeamPerson {
    userId: string;
    name: string;
    /** "" for one without a picture: an old message may still name the one they had. */
    picture: string;
    /** Their job title. */
    title: string;
    /** Their own team, when it is not this one. */
    team: string;
    about: string;
    status: string;
    /** When their status ends by itself. */
    statusUntil: number | null;
    email: string;
    /** Both only where the person shares them. */
    place: string;
    timeZone: string;
    joined: number | null;
}

export interface ProfilePicturesStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

export type ProfilePictures = ReturnType<typeof createProfilePictures>;

type Raw = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");

function personOf(row: Raw): TeamPerson {
    return {
        userId: text(row.userId),
        name: text(row.userName),
        picture: text(row.avatarImgPath),
        title: text(row.role),
        // `teamName` is the team that was asked about, also on a row of another one.
        team: row.isExternal === true ? text(row.homeTeamName) : "",
        about: text(row.aboutMe).trim(),
        status: text(row.customStatus),
        statusUntil: Date.parse(text(row.customStatusExpiry)) || null,
        email: text(row.userEmail),
        place: text(row.currentLocation),
        timeZone: text(row.timezone),
        joined: Date.parse(text(row.tsJoined)) || null,
    };
}

export function createProfilePictures(options: {
    store: ProfilePicturesStore;
    /** Null in a build with no servers. */
    api: Api | null;
    teamId: string;
    now?: () => number;
    onError?: (error: unknown) => void;
}) {
    const { store, api, teamId, now = Date.now, onError = () => {} } = options;
    let people: ReadonlyMap<string, TeamPerson> = new Map();
    let asked: number | null = null;
    let stopped = false;
    const listeners = new Set<() => void>();

    function publish(next: Iterable<TeamPerson>) {
        people = new Map([...next].map((person) => [person.userId, person]));
        listeners.forEach((listener) => listener());
    }
    const keep = () => store.setMark(KEY, JSON.stringify([...people.values()]));

    async function fetchAll(from: Api): Promise<TeamPerson[]> {
        const found: TeamPerson[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < MOST_PAGES; page += 1) {
            const answer = await from.get<{
                data?: { members?: unknown };
                has_more?: unknown;
                next_cursor?: unknown;
            }>("/api/v2/team/getTeamMembers/", { team_id: teamId, limit: PAGE, cursor });
            const members = answer?.data?.members;
            if (!Array.isArray(members)) throw new Error("not a list of people");
            for (const row of members as (Raw | null)[]) {
                if (row && text(row.userId) && row.isDeleted !== true) found.push(personOf(row));
            }
            if (answer.has_more !== true || typeof answer.next_cursor !== "string") break;
            cursor = answer.next_cursor;
        }
        return found;
    }

    /** Fails as any request does. */
    async function readAll(from: Api) {
        asked = now();
        try {
            const found = await fetchAll(from);
            if (stopped) return;
            publish(found);
            await keep();
        } catch (error) {
            // What was kept stays, and the next connection asks again.
            asked = null;
            throw error;
        }
    }

    return {
        /** "" when the person has none, null when the list does not have them. */
        of: (userId: string): string | null => people.get(userId)?.picture ?? null,

        /** The same one until something of them changes. */
        person: (userId: string): TeamPerson | null => people.get(userId) ?? null,

        /** Everyone, by name as the server has them. A new one only when the list was read. */
        all: (): ReadonlyMap<string, TeamPerson> => people,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** What was kept the last time. */
        async open() {
            try {
                const kept = await store.mark(KEY);
                if (kept) publish(JSON.parse(kept) as TeamPerson[]);
            } catch (error) {
                onError(error);
            }
        },

        async refresh() {
            if (!api || stopped || (asked !== null && now() - asked < FRESH_MS)) return;
            await readAll(api).catch(onError);
        },

        /** The whole list now, for a page that shows it. Fails as any request does. */
        async load() {
            if (stopped) throw new ApiError("offline");
            if (api) await readAll(api);
        },

        /** One person as they are now. "gone": not in this team. Fails as any request does. */
        async loadPerson(userId: string): Promise<"ready" | "gone"> {
            if (stopped) throw new ApiError("offline");
            const known = people.get(userId);
            if (!api) return known ? "ready" : "gone";
            // The answer for one person does not have those of another team, nor all of a person.
            if (!known || known.team) {
                await readAll(api);
                return people.has(userId) ? "ready" : "gone";
            }
            const answer = await api.get<Raw | null>("/api/v2/team/getTeamMemberInfo/", {
                team_id: teamId,
                user_id: userId,
            });
            if (stopped) return "ready";
            if (text(answer?.userId) !== userId) throw new ApiError("server");
            const person = { ...personOf(answer!), joined: known.joined };
            if (JSON.stringify(person) !== JSON.stringify(known)) {
                // In its place, as the list is in order.
                publish([...people.values()].map((one) => (one.userId === userId ? person : one)));
                await keep();
            }
            return "ready";
        },

        stop() {
            stopped = true;
        },
    };
}
