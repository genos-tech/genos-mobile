import { getLinkingURL } from "expo-linking";
import { Platform, Settings } from "react-native";

/**
 * The emulator check says what to show as the iPhone's says it with launch arguments: here in the
 * address the app is started with (`genos-dev://?genosTestSession=1&genosTestPath=/chats`). Android
 * has no `Settings`, so they are kept in memory. Only in a build with the simulator check, which a
 * release refuses. Imported before anything that reads a switch.
 */
if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && Platform.OS === "android") {
    const query = getLinkingURL()?.split("?")[1] ?? "";
    const values: Record<string, unknown> = Object.fromEntries(new URLSearchParams(query));
    Settings.get = (key: string) => values[key] ?? null;
    Settings.set = (more: object) => void Object.assign(values, more);
}
