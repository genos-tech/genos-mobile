/** The ways into a huddle. Each one goes through the window before it, but for a call that runs. */
import { router } from "expo-router";

import { openCall } from "./huddle";

export function goToCall(): void {
    router.navigate("/call");
}

/** `join`: into the one that runs, and no new one when it ended meanwhile. */
export function goToHuddle(channelId: string, { join = false } = {}): void {
    const call = openCall()?.get();
    if (call?.channelId === channelId && call.phase !== "moved") return goToCall();
    router.navigate(`/huddle?chat=${encodeURIComponent(channelId)}${join ? "&join=1" : ""}`);
}
