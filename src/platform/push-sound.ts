/**
 * The sound of a notification on this phone (`modules/genos-push`). The choice is kept where the
 * notification extension reads it, so the server is not asked. `sounds.json` there lists the
 * sounds and names the default.
 */
import { requireOptionalNativeModule } from "expo";
import * as Notifications from "expo-notifications";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";

import sounds from "../../modules/genos-push/sounds.json";

export const SOUNDS: readonly { id: string; name: string }[] = sounds.sounds;
/** iOS's own sound (`PushSound.swift`). */
export const SYSTEM_SOUND = "default";
/** What the notification that only tries iOS's own sound carries. */
const SOUND_TRY = "soundTry";
/** One the app made to try a sound: it is heard, and shown nowhere. */
export const isSoundTry = (data: unknown): boolean =>
    (data as Record<string, unknown> | null | undefined)?.[SOUND_TRY] === true;

interface Native {
    isBuilt(): boolean;
    sound(): string | null;
    chooseSound(id: string): boolean;
    playSound(id: string): void;
}

const native = Platform.OS === "ios" ? requireOptionalNativeModule<Native>("GenosPush") : null;
const built = native?.isBuilt() === true ? native : null;

const told = new Set<() => void>();
const subscribe = (tell: () => void) => {
    told.add(tell);
    return () => {
        told.delete(tell);
    };
};

function chosen(): string {
    const kept = built?.sound();
    if (!kept) return sounds.default;
    if (kept === SYSTEM_SOUND || SOUNDS.some(({ id }) => id === kept)) return kept;
    // One that a later build no longer has: as if nothing was chosen.
    built?.chooseSound("");
    return sounds.default;
}

export const useChosenSound = (): string => useSyncExternalStore(subscribe, chosen);

export const pushSound = {
    /** False when it could not be kept. */
    choose(id: string): boolean {
        const kept = built?.chooseSound(id) === true;
        told.forEach((tell) => tell());
        return kept;
    },
    play(id: string): void {
        if (id !== SYSTEM_SOUND) return built?.playSound(id);
        // iOS's own sound is no file the app can read: a notification that shows nothing plays it.
        void Notifications.scheduleNotificationAsync({
            content: { title: "Genos", sound: "default", data: { [SOUND_TRY]: true } },
            trigger: null,
        }).catch(() => {});
    },
};
