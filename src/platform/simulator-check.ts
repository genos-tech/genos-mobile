import { Settings } from "react-native";

/**
 * Lets the CI simulator job prove that something really happened: the app writes it to its own
 * preferences, which the job reads. Off unless the build sets `EXPO_PUBLIC_SIMULATOR_CHECK=1`,
 * which `app.config.ts` refuses for a release.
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
    markCheck("genosOpenedScreen", screen);
}
