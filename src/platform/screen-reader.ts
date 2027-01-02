/** Whether VoiceOver or TalkBack reads the screen aloud, followed from the start of the app. */
import { AccessibilityInfo, type HostInstance } from "react-native";

let reading = false;
void AccessibilityInfo.isScreenReaderEnabled().then(
    (on) => (reading = on),
    () => {}
);
AccessibilityInfo.addEventListener("screenReaderChanged", (on) => (reading = on));

/** The simulator job takes its picture later than that. */
const NOTICE_MS = process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" ? 300_000 : 4_000;

/** How long something stays that goes away by itself: longer when it is listened to. */
export const noticeMs = (): number => Math.max(NOTICE_MS, reading ? 15_000 : 0);

/** A new screen takes the reader to its first part a moment after it came in. */
const AFTER_SCREEN_MS = 900;

/** Moves the reader to one part of a screen that just opened. Returns how to call that off. */
export function readFrom(part: () => HostInstance | null): () => void {
    const timer = setTimeout(() => {
        const view = part();
        if (view && reading) AccessibilityInfo.sendAccessibilityEvent(view, "focus");
    }, AFTER_SCREEN_MS);
    return () => clearTimeout(timer);
}

/** Moves the reader to one part at once, where the part it was on has gone. */
export function focusOn(view: HostInstance | null): void {
    if (view && reading) AccessibilityInfo.sendAccessibilityEvent(view, "focus");
}

/** Reads something aloud that appeared, after what is being read now. */
export const announce = (text: string): void =>
    AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });
