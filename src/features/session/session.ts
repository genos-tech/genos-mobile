/** The app's one session, and the hook that follows it. */
import { useSyncExternalStore } from "react";
import { AppState, Settings } from "react-native";

import { send } from "@/platform/http";
import { installMark, keyStore } from "@/platform/key-store";
import { servers } from "@/platform/servers";
import { createApi } from "@shared/api";
import { createAppSession } from "@shared/app-session";
import { Session, type SessionServer } from "@shared/session";

import { flow } from "./flow";
import {
    hasNoTeam,
    TEST_SESSION_ENABLED,
    testFlow,
    testGrant,
    withTestSessions,
} from "./test-session";

/** Null in a build that names no server. */
export const appSession = servers.api ? createAppSession({ base: servers.api, send }) : null;

const noServer: SessionServer = {
    renew: async () => ({ kind: "unavailable" }),
    end: async () => "unavailable",
};
const server = appSession ?? noServer;

export const session = new Session(
    keyStore,
    TEST_SESSION_ENABLED ? withTestSessions(server) : server
);

/** Null in a build that names no server. */
export const api = servers.api
    ? createApi({
          base: servers.api,
          send,
          token: (options) => session.accessToken(options),
      })
    : null;

export function useSessionState() {
    return useSyncExternalStore(session.subscribe, () => session.state);
}

/** Signed out here, and the server has not confirmed it yet. */
export function useSignOutUnconfirmed() {
    return useSyncExternalStore(session.subscribe, () => session.signOutUnconfirmed);
}

const FIRST_RETRY_MS = 15_000;
const LONGEST_RETRY_MS = 300_000;

/** While the app is open, asks the server again until it confirms the sign-out. */
function followSignOut() {
    let wait = FIRST_RETRY_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const follow = () => {
        if (!session.signOutUnconfirmed) {
            clearTimeout(timer);
            timer = undefined;
            wait = FIRST_RETRY_MS;
        } else if (!timer) {
            timer = setTimeout(async () => {
                await session.finishSignOut();
                timer = undefined;
                wait = Math.min(wait * 2, LONGEST_RETRY_MS);
                follow();
            }, wait);
        }
    };
    session.subscribe(follow);
    AppState.addEventListener("change", (state) => {
        if (state === "active") void session.finishSignOut();
    });
}

let following = false;

let opening: Promise<void> | null = null;
let openedEarly = false;

/**
 * Call once at app start, and again only when it failed. `early`: for a call that comes before the
 * first screen, which then takes what is open.
 */
export function startSession({ early = false } = {}): Promise<void> {
    if (early && session.state.status !== "restoring") return Promise.resolve();
    if (!early && openedEarly) {
        openedEarly = false;
        return opening ?? Promise.resolve();
    }
    if (!opening) {
        openedEarly = early;
        opening = openSession()
            .catch((error: unknown) => {
                openedEarly = false;
                throw error;
            })
            .finally(() => (opening = null));
    }
    return opening;
}

async function openSession(): Promise<void> {
    if (installMark.isFreshInstall()) {
        await session.discard();
        installMark.set();
    }
    await session.restore();
    if (!following) {
        following = true;
        followSignOut();
    }
    // Not waited for: the app opens without a network.
    void session.finishSignOut();
    // CI opens a screen with launch arguments: it has no way to tap.
    if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && TEST_SESSION_ENABLED) {
        // The job looks afterwards whether the system kept the answer.
        const address = Settings.get("genosTestAddress");
        if (address) await send(address, { method: "GET", headers: {} }).catch(() => {});
        flow.set(testFlow(Settings.get("genosTestPath")));
        if (Settings.get("genosTestSession")) {
            const { account, ...tokens } = testGrant();
            const path: unknown = Settings.get("genosTestPath");
            const toConfirm = path === "/welcome" || undefined;
            const none = path === "/choose-team" || hasNoTeam(path);
            const teamId = none ? null : account.teamId;
            await session.start({ ...tokens, account: { ...account, toConfirm, teamId } });
        }
    }
}
