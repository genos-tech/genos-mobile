/**
 * Keeps the tab the person is on, and brings them back to it: at the start of the app, to the
 * Inbox instead after a long time away, also when the app was still there. A notification or a
 * link wins over both. It draws nothing.
 */
import { router, usePathname, useSegments } from "expo-router";
import { type RefObject, useEffect, useRef } from "react";
import { AppState } from "react-native";

import { choices } from "@/features/choices/choices";
import { arrivedSince } from "@/features/links/arrival";
import { tapWaits } from "@/platform/push";
import { openingTab, type TabName, wasLongAway } from "@shared/choices";

import { TABS } from "./tabs";

const PATHS = { inbox: "/inbox", chats: "/", tasks: "/tasks", notes: "/notes" } as const;

/** A notification that was tapped is heard of a moment after the app is in front again. */
export const SETTLE_MS = 300;

/** `placedRef`: set once the app was started, so that another team does not move anyone. */
export function KeptPlace({ placedRef }: { placedRef: RefObject<boolean> }) {
    const segments: string[] = useSegments();
    const path = usePathname();
    const tab: TabName | null =
        segments[0] === "(tabs)"
            ? (TABS.find(({ group }) => group === segments[1])?.name ?? null)
            : null;
    const shown = useRef(tab);
    useEffect(() => {
        shown.current = tab;
    }, [tab]);

    // Before the effect below, which writes over what is read here.
    useEffect(() => {
        if (placedRef.current) return;
        placedRef.current = true;
        // Somewhere else than the first screen: something asked for it.
        if (path !== "/" || arrivedSince(0) || tapWaits()) return;
        const wanted = openingTab(choices.get(), Date.now());
        if (wanted !== "chats") router.navigate(PATHS[wanted]);
        // Once: the path is that of the start.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [placedRef]);

    useEffect(() => {
        if (tab) choices.set({ tab, seenAt: Date.now() });
    }, [tab]);

    useEffect(() => {
        // "inactive": under a system alert, the control centre or the app switcher.
        let front = !["background", "inactive"].includes(AppState.currentState ?? "active");
        let timer: ReturnType<typeof setTimeout> | undefined;
        const subscription = AppState.addEventListener("change", (state) => {
            if (state !== "active") {
                // Only on the way out: on the way back the system says "background" again.
                if (front) choices.set({ seenAt: Date.now() });
                front = false;
                return;
            }
            front = true;
            const left = choices.get().seenAt;
            const now = Date.now();
            choices.set({ seenAt: now });
            if (left === null || !wasLongAway(left, now)) return;
            clearTimeout(timer);
            timer = setTimeout(() => {
                // Not from under a sheet, where something may be half filled in.
                const at = shown.current;
                if (at && at !== "inbox" && !arrivedSince(left) && !tapWaits()) {
                    router.navigate(PATHS.inbox);
                }
            }, SETTLE_MS);
        });
        return () => {
            clearTimeout(timer);
            subscription.remove();
        };
    }, []);

    return null;
}
