import { Linking } from "react-native";

import { followed } from "@/features/teams/open-in-team";
import { log } from "@/platform/log";
import type { AppLink } from "@shared/links";
import { openable } from "@shared/safe-link";

import { openScreen } from "./open-screen";

export { openScreen };

/** In the team it is about, when that is another one of this person's. */
export function openLink(link: AppLink): void {
    if (!followed(link)) openScreen(link);
}

/** Opens an address from a message, if it is a kind that may be opened. */
export function openAddress(href: string): void {
    const target = openable(href);
    if (!target) return;
    if ("app" in target) return openLink(target.app);
    Linking.openURL(target.url).catch((error: unknown) =>
        log.warn("link.open_failed", { name: (error as Error).name })
    );
}
