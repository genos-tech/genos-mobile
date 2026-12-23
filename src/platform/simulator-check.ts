import { Settings } from "react-native";

/**
 * Lets the CI simulator job prove that something really happened: the app writes it to its own
 * preferences, which the job reads. Off unless the build sets `EXPO_PUBLIC_SIMULATOR_CHECK=1`,
 * which `app.config.ts` refuses for a release.
 *
 * For screens, the job says which one it waits for, and only that one is recorded. A screen passed
 * on the way there is left out, because the job may not see a second write of the same value.
 */
export function markCheck(
    key: "genosOpenedScreen" | "genosStore" | "genosWebPart" | "genosLine",
    value: string
) {
    if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1") {
        Settings.set({ [key]: value });
    }
}

export function markScreenOpened(screen: string) {
    if (Settings.get("genosExpectedScreen") === screen) markCheck("genosOpenedScreen", screen);
}

/** DIAGNOSIS: leaves out one part of the app, to see which one is at fault. */
export const omitted = (part: "web" | "store" | "line") =>
    process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && Settings.get("genosTestOmit") === part;
