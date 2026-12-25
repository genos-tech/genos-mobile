import { useCallback, useSyncExternalStore } from "react";
import { Alert } from "react-native";

import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import type { Outcome } from "@shared/actions";
import type { Flags, FlagsState } from "@shared/flags";

const never = () => () => {};

/** The person's flags and reminders, or null while their data is not open. */
export function useFlagActions(): Flags | null {
    const state = useDataState();
    return state.status === "ready" ? state.data.flags : null;
}

/** One value of them. The component is drawn again only when that value changes. */
function useFlagValue<T>(select: (state: FlagsState) => T): T | null {
    const flags = useFlagActions();
    return useSyncExternalStore(flags?.subscribe ?? never, () =>
        flags ? select(flags.get()) : null
    );
}

export const useFlags = (): FlagsState | null => useFlagValue((state) => state);

export const useFlaggedCount = (): number => useFlagValue((state) => state.open.length) ?? 0;

/** When the person is reminded of a message, or null. */
export const useReminder = (messageId: string): number | null =>
    useFlagValue((state) => state.reminders.get(messageId) ?? null);

/** Null for a message that is not flagged; else with the time of its reminder, in words. */
export function useFlagMark(
    messageId: string | null,
    times: Times
): { remind: string | null } | null {
    const now = useToday();
    // A number, so that a row is drawn again only when its own mark changes. 0 without a reminder.
    const at = useFlagValue(({ flags, reminders }) => {
        const flag = messageId === null ? undefined : flags.get(messageId);
        return flag && !flag.completedAt ? (reminders.get(flag.messageId) ?? 0) : null;
    });
    return at === null ? null : { remind: at ? times.ahead(at, now) : null };
}

/** Says why something the person did has not happened. */
export function useTell(): (outcome: Outcome) => void {
    const t = useMessages();
    return useCallback(
        (outcome) => {
            if (outcome === "done") return;
            const words = outcome === "offline" ? t.chat.offlineAction : t.chat.refused;
            Alert.alert(words.title, words.body);
        },
        [t]
    );
}
