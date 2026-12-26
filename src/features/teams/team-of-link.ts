/** Which team a link or a tapped notification is about, when it is not the one that is open. */
import type { Data } from "@/features/data/data";
import type { Api } from "@shared/api";
import type { AppLink, NoteKind } from "@shared/links";

type Known = Pick<Data, "chats" | "teams" | "tasks" | "notes">;
type Asked = Pick<Api, "get" | "post">;

/** The numbers genos-api gives the kinds of notes. */
const NOTE_TYPES: Record<NoteKind, number> = { personal: 1, task: 2, chat: 3 };
/** The person tapped and waits. After this it opens here, which is right for most. */
const LONGEST_MS = 3_000;

/** Whether what the phone has of the open team says that it is there. */
function isKnownHere(link: AppLink, { chats, tasks, notes }: Known): boolean {
    // A direct chat is in every team that both are in.
    if (link.screen === "chat") return chats.get().chats.some((chat) => chat.id === link.id);
    if (link.screen !== "task" && link.screen !== "note") return true;
    const project = link.projectId;
    if (project && tasks.get("projects").value?.some(({ id }) => String(id) === project)) {
        return true;
    }
    if (link.screen === "task") return false;
    const same = ({ id, kind }: { id: string; kind: NoteKind }) =>
        id === link.id && kind === link.kind;
    return notes.get().value?.notes.some(same) ?? false;
}

/** Only then is it worth to ask: a person with one team never waits for it. */
export function mayBeElsewhere(link: AppLink, data: Known): boolean {
    const teams = data.teams.get();
    return (!teams || teams.length > 1) && !isKnownHere(link, data);
}

/** The team as the server says it. Undefined when it does not, or not to this person. */
async function ask(link: AppLink, api: Asked): Promise<unknown> {
    switch (link.screen) {
        case "chat": {
            const path = `/api/v3/channels/${link.id}/`;
            return (await api.get<{ teamId?: unknown } | null>(path))?.teamId;
        }
        case "task": {
            const answer = await api.get<{ cards?: { teamId?: unknown }[] } | null>(
                "/api/v3/tasks/cards/",
                { ids: link.id }
            );
            return answer?.cards?.[0]?.teamId;
        }
        case "note": {
            // It changes nothing: what this person may do with the note, and its team.
            const answer = await api.post<{ team_id?: unknown } | null>(
                "/api/v2/note/role/check/",
                { note_type: NOTE_TYPES[link.kind], note_id: Number(link.id) }
            );
            return answer?.team_id;
        }
    }
}

/** Null: it opens here, also when nobody can say. `named`: the team a notification says. */
export async function otherTeamOf({
    link,
    named,
    here,
    data,
    api,
}: {
    link: AppLink;
    named?: unknown;
    /** The team that is open. */
    here: string;
    data: Known;
    api: Asked | null;
}): Promise<string | null> {
    if (typeof named === "string" && named) {
        const listed = link.screen === "chat" && isKnownHere(link, data);
        return named === here || listed ? null : named;
    }
    if (!api || !mayBeElsewhere(link, data)) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), LONGEST_MS);
    });
    const find = async () => {
        const team = await ask(link, api);
        if (typeof team !== "string" || team === here) return null;
        const mine = ({ id }: { id: string }) => id === team;
        // Shared with this person from a team they are not in: that opens here. The list may be
        // from before they joined.
        const known = data.teams.get()?.some(mine) || (await data.teams.refresh()).some(mine);
        return known ? team : null;
    };
    const found = await Promise.race([find().catch(() => null), late]);
    clearTimeout(timer);
    return found;
}
