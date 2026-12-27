/** The ways into a huddle. Each one goes through the window before it, but for a call that runs. */
import { type Href, router } from "expo-router";

import { toRoute } from "@/features/links/to-route";
import { noteKindOf, type Thing } from "@shared/huddle-things";

import { openCall } from "./huddle";

export function goToCall(): void {
    router.navigate("/call");
}

/** The screens of a huddle itself. */
export const HUDDLE_SCREENS: readonly string[] = [
    "/call",
    "/call-people",
    "/call-things",
    "/huddle",
    "/huddle-settings",
];

/** Over the call, which goes on under it. */
export const showPeople = (): void => router.push("/call-people");
export const showThings = (): void => router.push("/call-things");
export const showSettings = (): void => router.push("/huddle-settings");

/** The screen that is under those of the call. `CallMark` is always there and says it. */
let under = "/";
export function isUnder(path: string, kind: unknown): void {
    if (HUDDLE_SCREENS.includes(path)) return;
    // Notes of two kinds can have the same number.
    under = decodeURIComponent(path) + (path.startsWith("/note/") ? `?kind=${String(kind)}` : "");
}

/** Another screen of the app: the call is put away and goes on. */
function openUnder(route: string): void {
    router.dismissTo("/call");
    router.back();
    if (under !== route) router.push(route as Href);
}

export const openChatOfCall = (channelId: string): void => openUnder(`/chat/${channelId}`);

export const openThing = (thing: Thing): void =>
    openUnder(
        toRoute(
            thing.kind === "task"
                ? { screen: "task", id: String(thing.id) }
                : { screen: "note", id: String(thing.id), kind: noteKindOf(thing) }
        )
    );

/** `join`: into the one that runs, and no new one when it ended meanwhile. */
export function goToHuddle(channelId: string, { join = false } = {}): void {
    const call = openCall()?.get();
    if (call?.channelId === channelId && call.phase !== "moved") return goToCall();
    router.navigate(`/huddle?chat=${encodeURIComponent(channelId)}${join ? "&join=1" : ""}`);
}
