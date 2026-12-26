/** Opens the sheet for what another app shared, whenever the app comes to the front. */
import { router } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";

import { useDataState } from "@/features/data/data";
import { log } from "@/platform/log";

import { hasShared, look } from "./share";

export function ShareHost() {
    const ready = useDataState().status === "ready";
    useEffect(() => {
        if (!ready) return;
        let gone = false;
        const open = () =>
            void look().then(
                () => {
                    if (hasShared() && !gone) router.navigate("/share");
                },
                (error: unknown) => log.warn("share.failed", { name: (error as Error).name })
            );
        if (AppState.currentState !== "background") open();
        const subscription = AppState.addEventListener("change", (state) => {
            if (state === "active") open();
        });
        return () => {
            gone = true;
            subscription.remove();
        };
    }, [ready]);
    return null;
}
