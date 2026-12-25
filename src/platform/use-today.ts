import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

const startOfDay = () => new Date().setHours(0, 0, 0, 0);

const listeners = new Set<() => void>();
let stop: (() => void) | null = null;

/** One timer for all of them, however many rows ask. */
function listen(): () => void {
    let timer: ReturnType<typeof setTimeout>;
    const changed = () => {
        clearTimeout(timer);
        timer = setTimeout(changed, new Date().setHours(24, 0, 0, 0) - Date.now());
        // Each looks at the day itself, and does nothing when it is the same.
        listeners.forEach((listener) => listener());
    };
    changed();
    const subscription = AppState.addEventListener("change", changed);
    return () => {
        clearTimeout(timer);
        subscription.remove();
    };
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    stop ??= listen();
    return () => {
        listeners.delete(listener);
        if (listeners.size) return;
        stop?.();
        stop = null;
    };
}

/**
 * A moment of the current day. It changes at midnight and when the app comes back on another day,
 * so "9:38" becomes "Yesterday" without anything else happening.
 */
export function useToday(): number {
    return useSyncExternalStore(subscribe, startOfDay);
}
