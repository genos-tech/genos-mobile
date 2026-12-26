/** A sheet that gives back what was chosen in it. */
import { type Href, router } from "expo-router";

export function sheetAnswer<T>(route: Href) {
    let waiting: ((value: T | null) => void) | null = null;
    /** By the sheet: the choice, or null when it is closed without one. */
    const answer = (value: T | null): void => {
        const next = waiting;
        waiting = null;
        next?.(value);
    };
    /** `to`: the same sheet, asked for something narrower. */
    const ask = (to: Href = route): Promise<T | null> => {
        answer(null);
        return new Promise((resolve) => {
            waiting = resolve;
            router.push(to);
        });
    };
    return { ask, answer };
}
