/** The app's one session, and the hook that follows it. */
import { useSyncExternalStore } from "react";
import { Settings } from "react-native";

import { installMark, keyStore } from "@/platform/key-store";
import { Session } from "@shared/session";

import { noServer, TEST_SESSION_ENABLED, testGrant, testServer } from "./test-session";

export const session = new Session(keyStore, TEST_SESSION_ENABLED ? testServer : noServer);

export function useSessionState() {
    return useSyncExternalStore(session.subscribe, () => session.state);
}

/** Call once at app start. */
export async function startSession(): Promise<void> {
    if (installMark.isFreshInstall()) {
        await session.discard();
        installMark.set();
    }
    await session.restore();
    // CI opens a signed-in screen with a launch argument: it has no way to tap.
    if (
        process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" &&
        TEST_SESSION_ENABLED &&
        Settings.get("genosTestSession")
    ) {
        await session.start(testGrant());
    }
}
