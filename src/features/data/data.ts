/**
 * The signed-in person's data while the app runs: the store on the device and, when the build has
 * servers, the API and the live connection. Sign-out stops all of it and deletes the database.
 */
import * as Crypto from "expo-crypto";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { api, session } from "@/features/session/session";
import { migrate, createStore } from "@/features/offline/store";
import { dateOf } from "@/i18n/time";
import { openDatabase, removeDatabase } from "@/platform/database";
import { log } from "@/platform/log";
import { noticeMs } from "@/platform/screen-reader";
import { servers } from "@/platform/servers";
import { markCheck } from "@/platform/simulator-check";
import { connectSocket } from "@/platform/socket";
import { type Capture, createCapture } from "@shared/capture";
import { createCaptureServer } from "@shared/capture-server";
import { type Chats, createChats } from "@shared/chats";
import { createInbox, type Inbox } from "@shared/inbox";
import { createInboxServer } from "@shared/inbox-server";
import { LiveConnection } from "@shared/live";
import type { OpenAccount } from "@shared/session";
import { type Actions, createActions } from "@shared/actions";
import type { Person } from "@shared/mentions";
import { peopleOf } from "@shared/people";
import { createThread, type Thread } from "@shared/thread";
import { createReads, type Reads } from "@shared/reads";
import { createRoom, type Room } from "@shared/room";
import { createSync } from "@shared/sync";

export interface Data {
    store: ReturnType<typeof createStore>;
    chats: Chats;
    /** Quick capture: what is written there, and what waits to be saved. */
    capture: Capture;
    /** Requests, mentions and reminders. */
    inbox: Inbox;
    /** Absent in a build with no servers. */
    sync: ReturnType<typeof createSync> | null;
    reads: Reads | null;
    /** The chat, not opened yet. */
    room: (channelId: string) => Room;
    /** One thread of a chat, not opened yet. */
    thread: (channelId: string, rootId: string) => Thread;
    /** Open on a screen, so they hear of a new connection. */
    rooms: Set<Room | Thread>;
    actions: Actions;
    /** Who can be named in a chat, or null without an answer. */
    people: (channelId: string) => Promise<Person[] | null>;
    userId: string;
}

type Running = Data & { stop: () => void };

let running: Promise<Running | null> | null = null;

/** What the screens see of it. */
export type DataState =
    | { status: "starting" }
    | { status: "ready"; data: Data }
    | { status: "failed" };

let shown: DataState = { status: "starting" };
let lastAccount: OpenAccount | null = null;
const listeners = new Set<() => void>();

function show(state: DataState) {
    shown = state;
    listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};

export const useDataState = (): DataState => useSyncExternalStore(subscribe, () => shown);

async function start(account: OpenAccount): Promise<Running> {
    const database = await openDatabase();
    await migrate(database);
    markCheck("genosStore", "encrypted");
    const store = createStore(database);
    const liveBase = servers.live;
    const onError = (error: unknown) => log.warn("sync.failed", { name: (error as Error).name });
    const { userId, teamId } = account;
    const rooms = new Set<Room | Thread>();
    const unreadIn = (chats: Chats, channelId: string) => {
        const chat = chats.get().chats.find((one) => one.id === channelId);
        return chat ? { count: chat.unreadCount, upTo: chat.latestMessage } : null;
    };
    const me = { userId, userName: account.name };
    const capture = createCapture({
        store,
        server: api && liveBase ? createCaptureServer(api, userId, teamId) : null,
        me: { userId, name: account.name },
        newId: () => Crypto.randomUUID(),
        today: () => dateOf(Date.now()),
        noticeMs,
        onError,
    });
    await capture.open();
    const inbox = createInbox({
        store,
        server: api && liveBase ? createInboxServer(api, teamId) : null,
        userId,
        teamId,
        onError,
    });
    if (!api || !liveBase) {
        // Kept out of a release: `app.config.ts` refuses the switch there.
        if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1") {
            const { fillWithTestCapture, fillWithTestChats, fillWithTestInbox } = await import(
                "./test-chats"
            );
            await fillWithTestChats(store, userId);
            await fillWithTestCapture(capture);
            await fillWithTestInbox(store, userId);
        }
        await inbox.open();
        const chats = createChats({ store, api: null, userId, teamId, onError });
        await chats.open();
        const room = (channelId: string) =>
            createRoom({
                channelId,
                store,
                api: null,
                catchUp: async () => true,
                userId,
                unread: unreadIn(chats, channelId),
                onError,
            });
        const thread = (channelId: string, rootId: string) =>
            createThread({
                channelId,
                rootId,
                store,
                api: null,
                catchUp: async () => true,
                onError,
            });
        const nothing = async () => null;
        return {
            store,
            chats,
            capture,
            inbox,
            sync: null,
            reads: null,
            room,
            thread,
            rooms,
            actions: createActions({ store, send: nothing, me, refresh: nothing }),
            people: nothing,
            userId,
            stop: () => {
                capture.stop();
                inbox.stop();
            },
        };
    }

    const live: LiveConnection = new LiveConnection({
        connect: (token) => connectSocket(liveBase, account, token),
        token: () => session.accessToken(),
        onConnected: () => {
            void chats.onConnected();
            void sync.onConnected().catch(onError);
            void capture.onConnected();
            void inbox.onConnected();
            rooms.forEach((room) => void room.onConnected());
        },
        onDropped: () => {
            chats.onDropped();
            capture.onDropped();
            inbox.onDropped();
        },
        onOffline: () => {
            chats.onOffline();
            inbox.onOffline();
        },
        onEvent: (name, payload) => {
            // The message is stored first: the list counts unread ones from the store.
            void sync.onEvent(name, payload).catch(onError);
            chats.onEvent(name, payload);
            inbox.onEvent(name, payload);
        },
    });
    const reads = createReads({
        store,
        userId,
        send: (name, payload) => live.request(name, payload) as Promise<{ ok?: boolean } | null>,
        onError,
    });
    const chats = createChats({
        store,
        api,
        sendReads: () => reads.flush(),
        userId,
        teamId,
        subscribe: (channelId) =>
            void live.request("channel.subscribe", { channel_id: channelId }),
        onError,
    });
    const sync = createSync({
        store,
        api,
        send: (name, payload) => live.request(name, payload),
        userId,
        newId: () => Crypto.randomUUID(),
        onOwn: (message) => void reads.wrote(message),
        onCaughtUp: (channelId) => void reads.caughtUp(channelId),
        onError,
    });

    await reads.open();
    await chats.open();
    await inbox.open();
    live.start();
    // The system stops a sleeping app's connection without telling it.
    const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") live.start();
        else if (state === "background") {
            // Kept on the device at least: the app may not wake up again.
            void reads.flush();
            live.stop();
        }
    });
    const stop = () => {
        sync.stop();
        chats.stop();
        reads.stop();
        capture.stop();
        inbox.stop();
        subscription.remove();
        live.stop();
    };
    const room = (channelId: string) =>
        createRoom({
            channelId,
            store,
            api,
            catchUp: sync.catchUp,
            userId,
            unread: unreadIn(chats, channelId),
            onError,
        });
    const thread = (channelId: string, rootId: string) =>
        createThread({ channelId, rootId, store, api, catchUp: sync.catchUp, onError });
    const actions = createActions({
        store,
        send: (name, payload) => live.request(name, payload),
        me,
        refresh: sync.catchUp,
    });
    const from = api;
    const people = (channelId: string) => peopleOf(from, channelId, userId, onError);
    return {
        store,
        chats,
        capture,
        inbox,
        sync,
        reads,
        room,
        thread,
        rooms,
        actions,
        people,
        userId,
        stop,
    };
}

export function startData(account: OpenAccount): Promise<Data | null> {
    if (running) return running;
    lastAccount = account;
    show({ status: "starting" });
    const mine = start(account).catch((error: unknown) => {
        log.error("data.start_failed", { name: (error as Error).name });
        if (running === mine) running = null;
        return null;
    });
    running = mine;
    void mine.then((data) => {
        // Not when the person signed out while it was starting.
        if (data ? running === mine : running === null) {
            show(data ? { status: "ready", data } : { status: "failed" });
        }
    });
    return mine;
}

/** After a failed start, such as a full device. */
export function retryData(): void {
    if (lastAccount) void startData(lastAccount);
}

async function removeData(): Promise<void> {
    const current = running;
    running = null;
    lastAccount = null;
    show({ status: "starting" });
    (await current)?.stop();
    await removeDatabase();
}

// Runs at sign-out, at a new sign-in, and to finish a clearing that was interrupted.
session.addWiper(removeData);
