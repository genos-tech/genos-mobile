import { Settings } from "react-native";

/**
 * Lets the CI simulator job prove that a screen really opened: the app writes its name to its own
 * preferences, which the job reads. Off unless the build sets `EXPO_PUBLIC_SIMULATOR_CHECK=1`,
 * which `app.config.ts` refuses for a release.
 *
 * The job says which screen it waits for, and only that one is recorded: one write per launch. A
 * screen passed on the way there is left out, because the job may not see a second write.
 */
export function markScreenOpened(screen: string) {
    if (
        process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" &&
        Settings.get("genosExpectedScreen") === screen
    ) {
        Settings.set({ genosOpenedScreen: screen });
    }
}
