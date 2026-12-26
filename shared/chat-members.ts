/** Who comes into a chat, and leaving it. */
import { type Outcome, outcomeOf } from "./actions";
import type { ChatProfile } from "./chat-profile";
import { ChatKind } from "./chats";
import type { Person } from "./mentions";

/** How many a chat of several people can have, as on the server. A group has no such limit. */
export const MOST_PEOPLE = 10;

/** "full": they do not fit, and nobody was added. "unsure": nobody knows whether they were. */
export type AddOutcome = Outcome | "full" | "unsure";

/** The start of the server's own sentence for it. */
const FULL = "A multi-person DM can have at most";

export interface ChatMembersOptions {
    send: (name: string, payload: unknown) => Promise<unknown>;
    userId: string;
    /** The ids of those who are in a chat now, as the server says. */
    read: (channelId: string) => Promise<string[]>;
    /** Tells people in their inbox that they were added to a group. */
    tell: (group: { id: string; name: string }, people: Person[]) => void;
}

/**
 * Whether this person can bring others in, as everyone in it can. The people of a project come from
 * the project, and what another team shares is staffed by that team's managers.
 */
export function canAddPeople(
    { kind, archived, hostTeam, members }: ChatProfile,
    userId: string
): boolean {
    if (kind !== ChatKind.group && kind !== ChatKind.people) return false;
    if (archived || hostTeam || !members) return false;
    return members.some((one) => one.userId === userId);
}

/** Leaving: "owner" is someone who has to hand the group on first. Null where nobody leaves. */
export function leaving(
    { kind, ownerId, isPrivate, members }: ChatProfile,
    userId: string
): "owner" | "creator" | "people" | "private" | "public" | null {
    if (!members?.some((one) => one.userId === userId)) return null;
    if (kind === ChatKind.people) return ownerId === userId ? "creator" : "people";
    if (kind !== ChatKind.group) return null;
    return ownerId === userId ? "owner" : isPrivate ? "private" : "public";
}

/** How many more fit in; null when any number does. */
export const roomFor = ({ kind, members }: ChatProfile): number | null =>
    kind === ChatKind.people ? Math.max(0, MOST_PEOPLE - (members?.length ?? 0)) : null;

export type ChatMembers = ReturnType<typeof createChatMembers>;

export function createChatMembers({ send, userId, read, tell }: ChatMembersOptions) {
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
            let outcome: AddOutcome = outcomeOf(ack);
            if (outcome === "offline") {
                // The answer was lost, which says nothing of what was done.
                const inside = await read(chat.id).catch(() => null);
                const all = inside && people.every((one) => inside.includes(one.userId));
                outcome = all ? "done" : "unsure";
            }
            // As the web does: only of a group.
            if (outcome === "done" && chat.kind === ChatKind.group) tell(chat, people);
            const said = String((ack as { message?: unknown } | null)?.message ?? "");
            return outcome === "refused" && said.includes(FULL) ? "full" : outcome;
        },

        /** The server then says that this person is out, and the chat goes from the device. */
        leave: async (chat: { id: string; kind: number }): Promise<Outcome> =>
            outcomeOf(
                await send("channel.member.remove", {
                    channel_id: chat.id,
                    channel_kind: chat.kind,
                    user_id: userId,
                })
            ),
    };
}
