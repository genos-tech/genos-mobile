import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

let on = false;
const listeners = new Set<() => void>();
const set = (value: boolean) => {
    on = value;
    listeners.forEach((listener) => listener());
};
let following = false;

function subscribe(listener: () => void) {
    listeners.add(listener);
    if (!following) {
        following = true;
        AccessibilityInfo.addEventListener("reduceMotionChanged", set);
        void AccessibilityInfo.isReduceMotionEnabled().then(set, () => {});
    }
    return () => void listeners.delete(listener);
}

/** The person asked the system for less movement. */
export const useReducedMotion = () => useSyncExternalStore(subscribe, () => on);
