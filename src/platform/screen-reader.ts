/** Whether VoiceOver or TalkBack reads the screen aloud, followed from the start of the app. */
import { AccessibilityInfo } from "react-native";

let reading = false;
void AccessibilityInfo.isScreenReaderEnabled().then(
    (on) => (reading = on),
    () => {}
);
AccessibilityInfo.addEventListener("screenReaderChanged", (on) => (reading = on));

/** How long something stays that goes away by itself: longer when it is listened to. */
export const noticeMs = (): number => (reading ? 15_000 : 4_000);

/** Reads something aloud that appeared, after what is being read now. */
export const announce = (text: string): void =>
    AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });
