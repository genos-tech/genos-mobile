/** The group chats of the team this person is not in: finding, joining and asking for one. */
import { type Api, ApiError } from "./api";
import { plain } from "./search";
import { joinRequestBody } from "./team-door";

export interface FoundGroup {
    id: string;
    name: string;
    description: string;
    /** Null for a private one: the server does not say it. */
    members: number | null;
    /** Its owner lets people in. Anyone in the team joins the others. */
    isPrivate: boolean;
    picture: string;
}

export interface GroupFinder {
    /** By name. Hidden groups are never told of. */
    groups(): Promise<FoundGroup[]>;
    join(id: string): Promise<void>;
    ask(group: FoundGroup): Promise<void>;
    /**
     * Asked for since the app started. The server does not tell what waits, and a second request
     * for the same group makes no second one there.
     */
    asked: ReadonlySet<string>;
}

const PAGE = 50;
/** A server that never says "no more" is stopped here. */
const MOST_PAGES = 100;

type Row = Record<string, unknown> | null;
const text = (value: unknown): string => (typeof value === "string" ? value : "");

export function createGroupFinder(options: {
    api: Api;
    teamId: string;
    me: { userId: string; name: string };
}): GroupFinder {
    const { api, teamId, me } = options;
    const asked = new Set<string>();

    async function open(): Promise<FoundGroup[]> {
        const found: FoundGroup[] = [];
        for (let page = 0; page < MOST_PAGES; page += 1) {
            const answer = await api.get<{ results?: unknown; hasMore?: unknown }>(
                "/api/v3/channels/directory/",
                { team_id: teamId, limit: String(PAGE), offset: String(page * PAGE) }
            );
            if (!Array.isArray(answer?.results)) throw new ApiError("server");
            for (const row of answer.results as Row[]) {
                const [id, name] = [text(row?.id), text(row?.title)];
                if (!id || !name || row?.isJoined === true) continue;
                found.push({
                    id,
                    name,
                    description: text(row?.description),
                    members: typeof row?.memberCount === "number" ? row.memberCount : null,
                    isPrivate: false,
                    picture: text(row?.profileImageUrl),
                });
            }
            if (answer.hasMore !== true) break;
        }
        return found;
    }

    async function closed(): Promise<FoundGroup[]> {
        const answer = await api.get<{ results?: unknown }>(
            "/api/v3/search/teamMembersAndGroups/",
            {
                team_id: teamId,
            }
        );
        if (!Array.isArray(answer?.results)) throw new ApiError("server");
        return (answer.results as Row[]).flatMap((row): FoundGroup[] => {
            const [id, name] = [text(row?.channelId), text(row?.name)];
            if (row?.type !== "Group" || !id || !name) return [];
            if (row.isPrivate !== true || row.isJoined !== false) return [];
            const picture = text(row.profileImageUrl);
            return [{ id, name, description: "", members: null, isPrivate: true, picture }];
        });
    }

    return {
        asked,

        async groups() {
            // A guest of the team is told of no groups: for them it answers "not found".
            const none = (error: unknown): FoundGroup[] => {
                if (error instanceof ApiError && error.kind === "not-found") return [];
                throw error;
            };
            const both = await Promise.all([open().catch(none), closed().catch(none)]);
            return both.flat().sort((a, b) => a.name.localeCompare(b.name));
        },

        async join(id) {
            await api.post(`/api/v3/channels/${encodeURIComponent(id)}/join/`, {});
        },

        async ask({ id, name }) {
            await api.post("/api/v2/inbox/joinGMRequest/", {
                team_id: teamId,
                item_body: joinRequestBody(me, teamId, [" wants to join GM - ", name, "."]),
                item_optionals: { gm_id: id, gm_name: name },
            });
            asked.add(id);
        },
    };
}

export function findGroups(groups: FoundGroup[], query: string): FoundGroup[] {
    const wanted = plain(query.trim());
    if (!wanted) return groups;
    return groups.filter((one) => plain(`${one.name}\n${one.description}`).includes(wanted));
}
