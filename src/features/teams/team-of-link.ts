/** Which team a tapped notification is about, when it is not the one that is open. */
import type { Data } from "@/features/data/data";
import type { Api } from "@shared/api";
import type { AppLink } from "@shared/links";

/** Null: it opens here, also when nobody can say. `named`: the team the notification says. */
export async function otherTeamOf({
    link,
    named,
    here,
    data,
    api,
}: {
    link: AppLink;
    named: unknown;
    /** The team that is open. */
    here: string;
    data: Pick<Data, "chats" | "teams">;
    api: Pick<Api, "get"> | null;
}): Promise<string | null> {
    // A direct chat is in every team that both are in.
    if (link.screen === "chat" && data.chats.get().chats.some((chat) => chat.id === link.id)) {
        return null;
    }
    if (typeof named === "string" && named) return named === here ? null : named;
    // A server from before it said the team. Asked only of who can be in another one.
    const teams = data.teams.get();
    if (link.screen !== "chat" || !api || (teams && teams.length < 2)) return null;
    const chat = await api
        .get<{ teamId?: unknown } | null>(`/api/v3/channels/${link.id}/`)
        .catch(() => null);
    const team = chat?.teamId;
    return typeof team === "string" && team !== here ? team : null;
}
