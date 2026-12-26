/** The reactions of a message as they are shown: one per emoji, in the order they came. */
import type { Message } from "./messages";

export interface Reaction {
    id: string;
    emoji: string;
    user: { userId?: string; userName?: string } | null;
}

/** One reaction of one person, added or taken back. */
export type ReactionChange =
    | { kind: "add"; reaction: Reaction }
    | { kind: "remove"; userId: string; emoji: string };

export interface ReactionGroup {
    emoji: string;
    count: number;
    mine: boolean;
    names: string[];
}

export const isReaction = (value: unknown): value is Reaction => {
    const r = value as Partial<Reaction> | null;
    return !!r && typeof r.id === "string" && typeof r.emoji === "string";
};

export const reactionsOf = (message: Message): Reaction[] =>
    Array.isArray(message.reactions) ? message.reactions.filter(isReaction) : [];

/** The same change twice, or one the person already sees, makes no difference. */
export function applyReaction(reactions: Reaction[], change: ReactionChange): Reaction[] {
    const { userId, emoji } =
        change.kind === "add"
            ? { userId: change.reaction.user?.userId, emoji: change.reaction.emoji }
            : change;
    const others = reactions.filter((r) => !(r.user?.userId === userId && r.emoji === emoji));
    if (change.kind === "remove") return others;
    const at = reactions.findIndex((r) => r.user?.userId === userId && r.emoji === emoji);
    if (at < 0) return [...reactions, change.reaction];
    return reactions.map((r, index) => (index === at ? change.reaction : r));
}

/** `hidden`: the people this person blocked. Their reactions are not shown, nor counted. */
export function groupReactions(
    message: Message,
    userId: string,
    hidden?: ReadonlySet<string>
): ReactionGroup[] {
    const groups = new Map<string, ReactionGroup>();
    for (const { emoji, user } of reactionsOf(message)) {
        if (user?.userId && hidden?.has(user.userId)) continue;
        const group = groups.get(emoji) ?? { emoji, count: 0, mine: false, names: [] };
        group.count += 1;
        group.mine ||= user?.userId === userId;
        if (user?.userName) group.names.push(user.userName);
        groups.set(emoji, group);
    }
    return [...groups.values()];
}
