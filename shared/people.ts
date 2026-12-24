/** The people of a chat, for naming one while typing. */
import type { Api } from "./api";
import type { Person } from "./mentions";

type Member = { userId?: unknown; user?: { userName?: unknown } | null } | null;

/** Null when the server gave no answer. The person themselves is not offered. */
export async function peopleOf(
    api: Api,
    channelId: string,
    me: string,
    onError: (error: unknown) => void
): Promise<Person[] | null> {
    try {
        const answer = await api.get<{ members?: unknown }>(
            `/api/v3/channels/${encodeURIComponent(channelId)}/members/`
        );
        const members = (Array.isArray(answer?.members) ? answer.members : []) as Member[];
        return members
            .flatMap((member) => {
                const name = member?.user?.userName;
                return typeof member?.userId === "string" && typeof name === "string"
                    ? { userId: member.userId, name }
                    : [];
            })
            .filter((person) => person.name && person.userId !== me);
    } catch (error) {
        onError(error);
        return null;
    }
}
