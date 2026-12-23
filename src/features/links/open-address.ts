import { router } from "expo-router";
import { Linking } from "react-native";

import { log } from "@/platform/log";
import type { AppLink } from "@shared/links";
import { openable } from "@shared/safe-link";

import { toRoute } from "./to-route";

export function openScreen(link: AppLink): void {
    // A tab is switched to; everything else opens on top, so "back" returns here.
    if ("id" in link) router.push(toRoute(link));
    else router.navigate(toRoute(link));
}

/** Opens an address from a message, if it is a kind that may be opened. */
export function openAddress(href: string): void {
    const target = openable(href);
    if (!target) return;
    if ("app" in target) return openScreen(target.app);
    Linking.openURL(target.url).catch((error: unknown) =>
        log.warn("link.open_failed", { name: (error as Error).name })
    );
}
