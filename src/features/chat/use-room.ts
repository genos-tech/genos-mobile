import { useIsFocused } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { useDataState } from "@/features/data/data";
import type { Message } from "@shared/messages";
import type { RoomState } from "@shared/room";

const never = () => () => {};
const LOADING: RoomState = {
    messages: [],
    unsent: [],
    status: "loading",
    older: "more",
    newFrom: null,
};

/** One chat, open for as long as its screen is there. */
export function useRoom(channelId: string) {
    const data = useDataState();
    const ready = data.status === "ready" ? data.data : null;
    const room = useMemo(() => ready?.room(channelId) ?? null, [ready, channelId]);
    useEffect(() => {
        if (!ready || !room) return;
        ready.rooms.add(room);
        void room.open();
        return () => {
            ready.rooms.delete(room);
            room.close();
        };
    }, [ready, room]);
    const state = useSyncExternalStore(room?.subscribe ?? never, () => room?.get() ?? LOADING);
    return { room, state, data: ready, broken: data.status === "failed" };
}

/** Marks the chat as read up to the newest message that is really in front of the person. */
export function useRead(channelId: string) {
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const focused = useIsFocused();
    const newest = useRef<Message | null>(null);

    const mark = useCallback(() => {
        const message = newest.current;
        if (!message || !data || !focused || AppState.currentState !== "active") return;
        if (data.reads && !data.reads.seen(message)) return;
        void data.chats.read(channelId, message.id);
    }, [data, focused, channelId]);

    // Also when the person comes back to it: nothing on the screen changes then.
    useEffect(() => {
        mark();
        const subscription = AppState.addEventListener("change", mark);
        return () => subscription.remove();
    }, [mark]);

    return useCallback(
        (message: Message) => {
            newest.current = message;
            mark();
        },
        [mark]
    );
}
