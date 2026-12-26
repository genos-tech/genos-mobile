/**
 * A link that arrives while there is no screen for it: signed out, before the person has said which
 * account or team, or while the session is still being read. It is kept and opened once the app is
 * open. A link only ever opens a screen, and the server decides what this person may see there.
 */
import { useEffect } from "react";

import { isOpen, type SessionState } from "@shared/session";
import type { AppLink } from "@shared/links";

import { openScreen } from "./open-address";

let waiting: { link: AppLink; routed: boolean } | null = null;

/** Whether there are screens to open a link on. */
export const isAppOpen = (state: SessionState): boolean =>
    state.status === "signed-in" && isOpen(state.account);

/** `routed`: the router has it too, and follows it by itself if the app opens straight away. */
export function keepLink(link: AppLink, routed: boolean): void {
    // The home screen is where the app opens anyway.
    if (link.screen !== "chats") waiting = { link, routed };
}

export function useWaitingLink(restoring: boolean, open: boolean): void {
    useEffect(() => {
        if (restoring) return;
        if (!open) {
            // The router had no screen for it, and has dropped it.
            if (waiting) waiting.routed = false;
            return;
        }
        const next = waiting;
        waiting = null;
        if (!next || next.routed) return;
        // After this render, which brings the screens.
        const timer = setTimeout(() => openScreen(next.link));
        return () => clearTimeout(timer);
    }, [restoring, open]);
}
