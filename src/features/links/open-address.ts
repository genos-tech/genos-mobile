import { Linking } from "react-native";

import { followed } from "@/features/teams/open-in-team";
import { log } from "@/platform/log";
import { openable } from "@shared/safe-link";

import { openScreen } from "./open-screen";

export { openScreen };

/** Opens an address from a message, if it is a kind that may be opened. */
export function openAddress(href: string): void {
    const target = openable(href);
    if (!target) return;
    if ("app" in target) {
        if (!followed(target.app)) openScreen(target.app);
        return;
    }
    Linking.openURL(target.url).catch((error: unknown) =>
        log.warn("link.open_failed", { name: (error as Error).name })
    );
}
