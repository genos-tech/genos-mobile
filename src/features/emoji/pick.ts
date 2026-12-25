/** Opens the picker and gives back what was chosen there. */
import { router } from "expo-router";

let waiting: ((value: string | null) => void) | null = null;

/** Null when the sheet was closed without a choice. */
export function pickEmoji(): Promise<string | null> {
    answerEmoji(null);
    return new Promise((resolve) => {
        waiting = resolve;
        router.push("/emoji");
    });
}

export function answerEmoji(value: string | null): void {
    const answer = waiting;
    waiting = null;
    answer?.(value);
}
