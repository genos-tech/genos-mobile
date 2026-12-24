/** Starting a direct or a group chat: who can be chosen, and making the chat. */
import { type Api, ApiError } from "./api";
import { ChatKind } from "./chats";

export interface Colleague {
    userId: string;
    name: string;
    /** Their job title; for a person of another team, that team. */
    detail: string;
    /** Of another team: a direct chat can be started with them, a group cannot take them. */
    external: boolean;
}

export interface Starter {
    /** Everyone a chat can be started with, without the person themselves. */
    people(): Promise<Colleague[]>;
    /** The direct chat with one person, new or the one there is. Its id. */
    direct(userId: string): Promise<string>;
    /** A new group chat. Its id. */
    group(name: string, isPrivate: boolean, memberIds: string[]): Promise<string>;
}

const PAGE = "200";
/** A server that never says "no more" is stopped here. */
const MOST_PAGES = 100;

type Row = Record<string, unknown> | null;

const text = (value: unknown): string => (typeof value === "string" ? value : "");

export function createStarter(options: { api: Api; teamId: string; userId: string }): Starter {
    const { api, teamId, userId } = options;

    async function make(body: object): Promise<string> {
        const answer = await api.post<{ channel?: { id?: unknown } }>("/api/v3/channels/", body);
        const id = answer?.channel?.id;
        if (typeof id !== "string") throw new ApiError("server");
        return id;
    }

    return {
        async people() {
            const found: Colleague[] = [];
            let cursor: string | undefined;
            for (let page = 0; page < MOST_PAGES; page += 1) {
                const answer = await api.get<{
                    data?: { members?: unknown };
                    has_more?: unknown;
                    next_cursor?: unknown;
                }>("/api/v2/team/getTeamMembers/", { team_id: teamId, limit: PAGE, cursor });
                const members = answer?.data?.members;
                if (!Array.isArray(members)) throw new ApiError("server");
                for (const row of members as Row[]) {
                    const id = text(row?.userId);
                    const name = text(row?.userName);
                    if (!id || !name || id === userId || row?.isDeleted === true) continue;
                    const external = row?.isExternal === true;
                    // Only what the list shows: the answer holds more about each person.
                    // `teamName` is the team that was asked about, also on a row of another one.
                    const detail = text(external ? row?.homeTeamName : row?.role);
                    found.push({ userId: id, name, detail, external });
                }
                if (answer.has_more !== true || typeof answer.next_cursor !== "string") break;
                cursor = answer.next_cursor;
            }
            return found;
        },

        direct: (other) => make({ kind: ChatKind.direct, team_id: teamId, other_user_id: other }),

        group: (name, isPrivate, memberIds) =>
            make({
                kind: ChatKind.group,
                team_id: teamId,
                title: name.trim(),
                is_private: isPrivate,
                member_user_ids: memberIds,
            }),
    };
}

/** The same letters in another width or case are the same letters. */
const plain = (value: string): string => value.normalize("NFKC").toLocaleLowerCase();

export function findColleagues(people: Colleague[], query: string): Colleague[] {
    const wanted = plain(query.trim());
    return wanted ? people.filter((person) => plain(person.name).includes(wanted)) : people;
}
