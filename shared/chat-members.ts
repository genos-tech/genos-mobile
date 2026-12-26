/** Who comes into a chat. */
import { type Outcome, outcomeOf } from "./actions";
import type { ChatProfile } from "./chat-profile";
import { ChatKind } from "./chats";
import type { Person } from "./mentions";

/** How many a chat of several people can have, as on the server. A group has no such limit. */
export const MOST_PEOPLE = 10;

/** "full": they do not fit, and nobody was added. */
export type AddOutcome = Outcome | "full";

/** The start of the server's own sentence for it. */
const FULL = "A multi-person DM can have at most";

export interface ChatMembersOptions {
    send: (name: string, payload: unknown) => Promise<unknown>;
    /** Tells people in their inbox that they were added to a group. */
    tell: (group: { id: string; name: string }, people: Person[]) => void;
}

/**
 * Whether this person can bring others in. The people of a project come from the project, and what
 * another team shares is staffed by that team's managers.
 */
export function canAddPeople(
    { kind, archived, hostTeam, members }: ChatProfile,
    userId: string
): boolean {
    if (kind !== ChatKind.group && kind !== ChatKind.people) return false;
    if (archived || hostTeam || !members) return false;
    return members.some((one) => one.userId === userId && !one.readOnly);
}

/** How many more fit in; null when any number does. */
export const roomFor = ({ kind, members }: ChatProfile): number | null =>
    kind === ChatKind.people ? Math.max(0, MOST_PEOPLE - (members?.length ?? 0)) : null;

export type ChatMembers = ReturnType<typeof createChatMembers>;

export function createChatMembers({ send, tell }: ChatMembersOptions) {
    return {
        /** All of them or nobody. Adding someone who is in it already changes nothing. */
        async add(
            chat: { id: string; kind: number; name: string },
            people: Person[]
        ): Promise<AddOutcome> {
            const ack = await send("channel.member.add", {
                channel_id: chat.id,
                user_ids: people.map((one) => one.userId),
            });
            const outcome = outcomeOf(ack);
            // As the web does: only of a group.
            if (outcome === "done" && chat.kind === ChatKind.group) tell(chat, people);
            const said = String((ack as { message?: unknown } | null)?.message ?? "");
            return outcome === "refused" && said.includes(FULL) ? "full" : outcome;
        },
    };
}
