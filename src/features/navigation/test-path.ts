/**
 * Lets the simulator job open a screen it cannot tap its way to, to take its picture. Only in a
 * build with the simulator check, which a release refuses, and only these screens.
 */
import { router } from "expo-router";
import { useEffect } from "react";
import { Settings } from "react-native";

const SCREENS = [
    "/account",
    "/ask",
    "/capture",
    "/chat/test-chat-2",
    "/inbox",
    "/chat/test-chat-2/thread/test-chat-2-2",
] as const;

export function useTestPath(signedIn: boolean) {
    useEffect(() => {
        if (!signedIn || process.env.EXPO_PUBLIC_SIMULATOR_CHECK !== "1") return;
        const path = SCREENS.find((screen) => screen === Settings.get("genosTestPath"));
        if (!path) return;
        // After the tabs are up, as if the person had opened it from there.
        const timer = setTimeout(() => router.push(path), 1000);
        return () => clearTimeout(timer);
    }, [signedIn]);
}
