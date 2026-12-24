/** Asks the server whether it still takes this version, at every start and return to the app. */
import Constants from "expo-constants";
import { useEffect, useSyncExternalStore } from "react";
import { AppState, Platform, Settings } from "react-native";

import { send } from "@/platform/http";
import { servers } from "@/platform/servers";
import { createUpdateCheck, VERSIONS_PATH } from "@shared/app-version";

const app = Platform.OS === "ios" ? "iphone" : "android";

async function ask(): Promise<unknown> {
    // For the picture of the simulator check. A release refuses the switch.
    if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1") {
        const wanted = Settings.get("genosTestPath") === "/update";
        return wanted ? { [app]: { minimum: "9999.0.0" } } : {};
    }
    if (!servers.api) return {};
    // Without the session: the list is the same for everybody.
    const reply = await send(`${servers.api}${VERSIONS_PATH}`, { method: "GET", headers: {} });
    if (reply.status !== 200) throw new Error("no list");
    return reply.json();
}

export const update = createUpdateCheck({
    app,
    version: Constants.expoConfig?.version ?? "",
    ask,
});

/** True once the server said that this version is too old. The app never waits for the answer. */
export function useOutdated(): boolean {
    useEffect(() => {
        void update.check();
        let left = false;
        const subscription = AppState.addEventListener("change", (state) => {
            // Not after a look at the notifications, which only makes the app inactive.
            if (state === "background") left = true;
            else if (state === "active" && left) {
                left = false;
                void update.check();
            }
        });
        return () => subscription.remove();
    }, []);
    return useSyncExternalStore(update.subscribe, () => update.outdated);
}
