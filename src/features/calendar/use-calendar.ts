import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { useDataState } from "@/features/data/data";
import { useOffline } from "@/features/tasks/use-tasks";
import { useToday } from "@/platform/use-today";
import type { CalendarState } from "@shared/calendar";

const never = () => () => {};
const NOT_YET: CalendarState = { copy: null, problem: null, loading: true };
const NOT_OPENED: CalendarState = { copy: null, problem: "failed", loading: false };

/**
 * The calendar as the device has it, read again when a screen with it comes to the front, and when
 * the app does: the person may have connected Google or moved a meeting meanwhile.
 */
export function useCalendar() {
    const data = useDataState();
    const calendar = data.status === "ready" ? data.data.calendar : null;
    const failed = data.status === "failed";
    // Also read anew while the screen stays in front, when the connection is back or it is another
    // day. A screen that is only mounted behind another asks for nothing.
    const offline = useOffline();
    const today = useToday();
    useFocusEffect(
        useCallback(() => {
            if (!calendar) return;
            void calendar.refreshIfOld();
            const subscription = AppState.addEventListener("change", (state) => {
                if (state === "active") void calendar.refreshIfOld(true);
            });
            return () => subscription.remove();
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [calendar, offline, today])
    );
    const state = useSyncExternalStore(
        calendar?.subscribe ?? never,
        () => calendar?.get() ?? (failed ? NOT_OPENED : NOT_YET)
    );
    return { calendar, ...state };
}

const TICK_MS = 30_000;

/** The moment, for what is on now or about to be. It moves on while the screen is in front. */
export function useNow(): number {
    const [now, setNow] = useState(() => Date.now());
    const [front, setFront] = useState(true);
    useFocusEffect(
        useCallback(() => {
            setFront(true);
            return () => setFront(false);
        }, [])
    );
    useEffect(() => {
        if (!front) return;
        const tick = () => setNow(Date.now());
        tick();
        const timer = setInterval(tick, TICK_MS);
        const subscription = AppState.addEventListener("change", tick);
        return () => {
            clearInterval(timer);
            subscription.remove();
        };
    }, [front]);
    return now;
}
