import { Platform, Settings } from "react-native";

/**
 * A few words kept on this phone, whichever team is open and also after a sign-out. Never anything
 * about a person or their work: that belongs in the team's database.
 */
// PLACEHOLDER on Android, which has no `Settings`: there it is kept only while the app runs.
export const kept = (key: string): unknown =>
    Platform.OS === "ios" ? Settings.get(key) : undefined;

export function keep(key: string, text: string): void {
    if (Platform.OS === "ios") Settings.set({ [key]: text });
}
