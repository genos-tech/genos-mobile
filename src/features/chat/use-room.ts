import { useIsFocused } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { useOfflineSince } from "@/features/chats/use-chats";
import { useDataState } from "@/features/data/data";
import type { Message } from "@shared/messages";
import type { Person } from "@shared/mentions";
import type { RoomState } from "@shared/room";
import type { ThreadState } from "@shared/thread";

const never = () => () => {};
const LOADING: RoomState = {
    messages: [],
    unsent: [],
    status: "loading",
    older: "more",
    newer: "end",
    target: null,
    newFrom: null,
    threads: {},
    failedIn: [],
};
const LOADING_THREAD: ThreadState = {
    root: null,
    replies: [],
    unsent: [],
    status: "loading",
    missing: 0,
    older: "idle",
    complete: false,
};

/** One chat, open for as long as its screen is there. `at`: at that message, not at its end. */
export function useRoom(channelId: string, at?: string) {
    const data = useDataState();
    const ready = data.status === "ready" ? data.data : null;
    const room = useMemo(() => ready?.room(channelId, at) ?? null, [ready, channelId, at]);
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

/** One thread, open for as long as its screen is there. */
export function useThread(channelId: string, rootId: string) {
    const data = useDataState();
    const ready = data.status === "ready" ? data.data : null;
    const thread = useMemo(
        () => ready?.thread(channelId, rootId) ?? null,
        [ready, channelId, rootId]
    );
    useEffect(() => {
        if (!ready || !thread) return;
        ready.rooms.add(thread);
        void thread.open();
        return () => {
            ready.rooms.delete(thread);
            thread.close();
        };
    }, [ready, thread]);
    const state = useSyncExternalStore(
        thread?.subscribe ?? never,
        () => thread?.get() ?? LOADING_THREAD
    );
    return { thread, state, data: ready, broken: data.status === "failed" };
}

/** Opening a chat, or coming back to its screen, takes the person's "unread" mark off it. */
export function useOpened(channelId: string): void {
    const state = useDataState();
    const chats = state.status === "ready" ? state.data.chats : null;
    const focused = useIsFocused();
    useEffect(() => (focused ? chats?.opened(channelId) : undefined), [chats, channelId, focused]);
}

/**
 * The people who can be named in a chat, asked for when the first "@" is typed. Without an answer
 * they are those who wrote what is on the screen, and the next "@" or connection asks again.
 */
export function usePeople(channelId: string, messages: Message[], wanted: number): Person[] {
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const offline = useOfflineSince() !== null;
    const [members, setMembers] = useState<Person[] | null>(null);
    const known = members !== null;
    useEffect(() => {
        if (!wanted || !data || known) return;
        let here = true;
        void data.people(channelId).then((people) => {
            if (here && people) setMembers(people);
        });
        return () => {
            here = false;
        };
    }, [wanted, data, channelId, offline, known]);
    return useMemo(() => {
        if (members || !wanted) return members ?? [];
        const writers = new Map<string, Person>();
        for (const { sender } of messages) {
            const { userId, userName } = (sender ?? {}) as { userId?: string; userName?: string };
            if (userId && userName && userId !== data?.userId) {
                writers.set(userId, { userId, name: userName });
            }
        }
        return [...writers.values()];
    }, [members, wanted, messages, data]);
}

/**
 * Marks the chat, or one thread of it, as read up to the newest message that is really in front of
 * the person. `inside`: the chat was opened somewhere in the middle, so what is in front of them
 * can be what they read long ago.
 */
export function useRead(channelId: string, threadRootId?: string, inside = false) {
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const focused = useIsFocused();
    const newest = useRef<Message | null>(null);

    const mark = useCallback(() => {
        const message = newest.current;
        if (!message || !data || !focused || AppState.currentState !== "active") return;
        if (inside && !threadRootId) {
            const chat = data.chats.get().chats.find((one) => one.id === channelId);
            if (!chat?.unreadCount || Number(message.seq) <= (chat.lastReadSeq ?? 0)) return;
        }
        if (data.reads && !data.reads.seen(message, threadRootId)) return;
        // The list counts the chat itself only.
        if (!threadRootId) void data.chats.read(channelId, message.id);
    }, [data, focused, channelId, threadRootId, inside]);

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
