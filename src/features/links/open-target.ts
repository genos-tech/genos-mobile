import { router } from "expo-router";
import { Linking } from "react-native";

import { log } from "@/platform/log";
import type { Target } from "@shared/inbox-row";
import { GENOS_WEB_HOST } from "@shared/links";

import { openScreen } from "./open-address";

/** Opens what a row of the inbox is about: here, or on the website while there is no screen. */
export function openTarget(target: Target): void {
    if ("app" in target) return openScreen(target.app);
    if ("report" in target)
        return router.push(`/genos-report/${encodeURIComponent(target.report)}`);
    if ("thread" in target) {
        const { chatId, rootId } = target.thread;
        return router.push(`/chat/${chatId}/thread/${rootId}`);
    }
    Linking.openURL(`https://${GENOS_WEB_HOST}${target.web}`).catch((error: unknown) =>
        log.warn("link.open_failed", { name: (error as Error).name })
    );
}
