/** Whether VoiceOver or TalkBack reads the screen aloud, followed from the start of the app. */
import { AccessibilityInfo, type HostInstance } from "react-native";

let reading = false;
void AccessibilityInfo.isScreenReaderEnabled().then(
    (on) => (reading = on),
    () => {}
);
AccessibilityInfo.addEventListener("screenReaderChanged", (on) => (reading = on));

/** How long something stays that goes away by itself: longer when it is listened to. */
// Probe only: long enough for the picture.
export const noticeMs = (): number => (reading ? 15_000 : 120_000);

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

/** Reads something aloud that appeared, after what is being read now. */
export const announce = (text: string): void =>
    AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });
