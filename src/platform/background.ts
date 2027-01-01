/**
 * What stands behind the person on this phone's camera (`modules/genos-background`). iOS only, and
 * not in a build from before it: there nothing is offered.
 */
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import type { Background } from "@shared/huddle-prefs";

interface Native {
    choose(kind: Background): void;
}

const native =
    Platform.OS === "ios" ? requireOptionalNativeModule<Native>("GenosBackground") : null;
const listeners = new Set<() => void>();
let chosen: Background = "none";

export const phoneBackground = {
    built: native !== null,
    /** One is chosen: every picture of the camera has to go through the phone's work first. */
    on: () => native !== null && chosen !== "none",
    choose(kind: Background) {
        if (chosen === kind) return;
        chosen = kind;
        native?.choose(kind);
        listeners.forEach((listener) => listener());
    },
    onChange(listener: () => void) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
    },
};
