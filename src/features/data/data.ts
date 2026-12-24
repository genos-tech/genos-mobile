/**
 * The signed-in person's data while the app runs: the store on the device and, when the build has
 * servers, the API and the live connection. Sign-out stops all of it and deletes the database.
 */
import * as Crypto from "expo-crypto";
import { AppState } from "react-native";

import { session } from "@/features/session/session";
import { migrate, createStore } from "@/features/offline/store";
import { openDatabase, removeDatabase } from "@/platform/database";
import { log } from "@/platform/log";
import { servers } from "@/platform/servers";
import { markCheck } from "@/platform/simulator-check";
import { connectSocket } from "@/platform/socket";
import { createApi } from "@shared/api";
import { LiveConnection } from "@shared/live";
import type { Account } from "@shared/session";
import { createSync } from "@shared/sync";

export interface Data {
    store: ReturnType<typeof createStore>;
    /** Absent in a build with no servers. */
    sync: ReturnType<typeof createSync> | null;
}

type Running = Data & { stop: () => void };

let running: Promise<Running | null> | null = null;

async function start(account: Account): Promise<Running> {
    const database = await openDatabase();
    await migrate(database);
    markCheck("genosStore", "encrypted");
    const store = createStore(database);
    const { api: apiBase, live: liveBase } = servers;
    if (!apiBase || !liveBase) return { store, sync: null, stop: () => {} };

    const onError = (error: unknown) => log.warn("sync.failed", { name: (error as Error).name });
    const live: LiveConnection = new LiveConnection({
        connect: (token) => connectSocket(liveBase, account, token),
        token: () => session.accessToken(),
        onConnected: () => void sync.onConnected().catch(onError),
        onEvent: (name, payload) => void sync.onEvent(name, payload).catch(onError),
    });
    const sync = createSync({
        store,
        api: createApi({
            base: apiBase,
            send: (url, init) => fetch(url, init),
            token: (options) => session.accessToken(options),
        }),
        send: (name, payload) => live.request(name, payload),
        userId: account.userId,
        newId: () => Crypto.randomUUID(),
        onError,
    });

    live.start();
    // The system stops a sleeping app's connection without telling it.
    const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") live.start();
        else if (state === "background") live.stop();
    });
    const stop = () => {
        sync.stop();
        subscription.remove();
        live.stop();
    };
    return { store, sync, stop };
}

export function startData(account: Account): Promise<Data | null> {
    running ??= start(account).catch((error: unknown) => {
        log.error("data.start_failed", { name: (error as Error).name });
        running = null;
        return null;
    });
    return running;
}

async function removeData(): Promise<void> {
    const current = running;
    running = null;
    (await current)?.stop();
    await removeDatabase();
}

// Runs at sign-out, at a new sign-in, and to finish a clearing that was interrupted.
session.addWiper(removeData);
