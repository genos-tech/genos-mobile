import { useMemo, useSyncExternalStore } from "react";

import { useDataState } from "@/features/data/data";
import { quickReactions, type TeamEmoji } from "@shared/emoji";
import type { EmojiState } from "@shared/emoji-store";

const NOTHING: EmojiState = { team: [], quick: quickReactions(null), recent: [] };
const never = () => () => {};

/** The team's emoji, the quick reactions and those used of late. */
export function useEmoji(): EmojiState {
    const state = useDataState();
    const emoji = state.status === "ready" ? state.data.emoji : null;
    return useSyncExternalStore(emoji?.subscribe ?? never, () => emoji?.get() ?? NOTHING);
}

const byName = new WeakMap<TeamEmoji[], Map<string, TeamEmoji>>();

export function useTeamEmoji(name: string | null): TeamEmoji | undefined {
    const { team } = useEmoji();
    return useMemo(() => {
        if (name === null) return undefined;
        let names = byName.get(team);
        if (!names) byName.set(team, (names = new Map(team.map((one) => [one.name, one]))));
        return names.get(name);
    }, [team, name]);
}
