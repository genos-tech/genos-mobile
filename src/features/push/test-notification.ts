/**
 * A notification that can be answered, for the check with a real finger (`scripts/test-touch.sh`).
 * It comes from the phone itself, and nothing listens at the address the answer is sent to, so the
 * way of an answer that does not get through is tried too.
 */
import * as Notifications from "expo-notifications";

import { pushReplies, type ReplyWords } from "@/platform/push-replies";

/**
 * The test stays 10 s and then leaves (`OutsideTouchTests.swift`), and a slow runner takes seconds
 * to leave. A notification that comes before the app has left can be lost.
 */
const SECONDS = 25;

export async function sendTestNotification(words: ReplyWords): Promise<void> {
    await Notifications.requestPermissionsAsync();
    pushReplies.offer("https://127.0.0.1:9", words);
    const chat = "test-chat-2";
    const reply = { id: "00000000-0000-4000-8000-000000000001", pass: "none", chat };
    await Notifications.scheduleNotificationAsync({
        content: {
            title: "Kiosk launch",
            body: "Can you open the museum tomorrow?",
            categoryIdentifier: "genos.message",
            // As the notification service extension leaves it.
            data: { body: { url: `genos://chat/${chat}`, reply } },
        },
        trigger: {
            type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
            seconds: SECONDS,
        },
    });
}
