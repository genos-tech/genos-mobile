import { useCallback, useEffect, useSyncExternalStore } from "react";
import { Alert } from "react-native";

import { rowLeaves } from "@/components/moving-list";
import { useDataState } from "@/features/data/data";
import { useTell } from "@/features/flags/use-flags";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import type { ChatPins, Pins } from "@shared/chat-pins";
import { format } from "@shared/format";
import type { Message } from "@shared/messages";

const never = () => () => {};

function useChatPins(): ChatPins | null {
    const state = useDataState();
    return (state.status === "ready" && state.data.chatPins) || null;
}

/** The pins of a chat while this is on the screen; null when they are not known. */
export function usePins(channelId: string, wanted = true): Pins | null {
    const pins = useChatPins();
    useEffect(() => (wanted ? pins?.watch(channelId) : undefined), [pins, channelId, wanted]);
    return useSyncExternalStore(pins?.subscribe ?? never, () => pins?.get(channelId) ?? null);
}

/** Whether they could not be read, and another try. */
export function usePinsFailed(channelId: string): { failed: boolean; retry: () => void } {
    const pins = useChatPins();
    const failed = useSyncExternalStore(
        pins?.subscribe ?? never,
        () => pins?.failed(channelId) ?? false
    );
    return { failed, retry: useCallback(() => pins?.retry(channelId), [pins, channelId]) };
}

/** Whether a message is pinned. A row is drawn again only when that changes. */
export function useIsPinned(message: Pick<Message, "channelId" | "id"> | null): boolean {
    const pins = useChatPins();
    return useSyncExternalStore(pins?.subscribe ?? never, () => !!message && !!pins?.has(message));
}

/** Pins a message for everyone, or takes that back, and says why it did not work. */
export function usePin(): (message: Message, on: boolean) => void {
    const t = useMessages();
    const pins = useChatPins();
    const tell = useTell();
    return useCallback(
        (message, on) => {
            if (!pins) return;
            haptics.selection();
            if (!on) rowLeaves();
            void pins.pin(message, on).then(
                (outcome) => {
                    if (outcome !== "full") return tell(outcome);
                    const limit = pins.get(message.channelId)?.limit ?? 0;
                    Alert.alert(t.pinned.full.title, format(t.pinned.full.body, { count: limit }));
                },
                () => tell("refused")
            );
        },
        [pins, tell, t]
    );
}
