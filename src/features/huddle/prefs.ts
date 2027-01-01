/** The person's huddle settings on this phone (`shared/huddle-prefs.ts`). */
import { useSyncExternalStore } from "react";

import { phoneBackground } from "@/platform/background";
import { kept, keep } from "@/platform/kept-text";
import { type HuddlePrefs, readPrefs } from "@shared/huddle-prefs";

const KEY = "genosHuddlePrefs";

let value: HuddlePrefs | null = null;
const listeners = new Set<() => void>();

/** The camera's pictures are changed outside the app's own code, which is told what was chosen. */
const told = (prefs: HuddlePrefs) => {
    phoneBackground.choose(prefs.background);
    return prefs;
};

export const huddlePrefs = (): HuddlePrefs => (value ??= told(readPrefs(kept(KEY))));

export function saveHuddlePrefs(change: Partial<HuddlePrefs>): void {
    value = told({ ...huddlePrefs(), ...change });
    keep(KEY, JSON.stringify(value));
    listeners.forEach((listener) => listener());
}

export const useHuddlePrefs = (): HuddlePrefs =>
    useSyncExternalStore((listener) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
    }, huddlePrefs);
