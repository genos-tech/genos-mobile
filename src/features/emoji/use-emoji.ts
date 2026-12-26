import { useCallback, useMemo, useSyncExternalStore } from "react";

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

const none = () => null;

/**
 * Asks where the phone holds a team's picture right now: the small still one of a built-in, or
 * the team's own file. Null when it is not on the phone, so that nothing waits for it.
 */
export function usePictureOnDevice(): (url: string) => string | null {
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    return useCallback(
        (url: string) => {
            const small = data?.pictures?.find(url);
            if (small) return small;
            const file = data?.files?.state(url);
            return file?.status === "ready" && file.file.picture ? file.file.uri : null;
        },
        [data]
    );
}

/** The small picture kept for this address, or null. */
export function useKeptPicture(url: string): string | null {
    const state = useDataState();
    const pictures = state.status === "ready" ? state.data.pictures : null;
    return useSyncExternalStore(
        pictures?.subscribe ?? never,
        pictures ? () => pictures.find(url) : none
    );
}
