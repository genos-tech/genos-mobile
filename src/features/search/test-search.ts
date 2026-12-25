/**
 * Lets the simulator job search, which it cannot do with a tap and a keyboard. Only in a build with
 * the simulator check, which a release refuses.
 */
import { type RefObject, useRef } from "react";
import { Settings } from "react-native";

import { useTestPress } from "@/platform/test-press";

/** The system ignores it while the screen still slides in. A person would tap again. */
const ASK_AGAIN_MS = 500;

interface Field {
    focus: () => void;
    setText: (text: string) => void;
}

/**
 * Opens the field and types what the job asked for. As with a person, there are no words before the
 * field has the keyboard, and no picture counts once it lost it. Tell it what the field reports.
 */
export function useTestSearch(
    name: string,
    field: RefObject<Field | null>,
    onType: (text: string) => void
): (open: boolean) => void {
    const open = useRef(false);
    const opened = useRef<(() => void) | null>(null);
    useTestPress(
        name,
        async () => {
            await new Promise<void>((done) => {
                opened.current = done;
                const ask = () => {
                    if (open.current) return done();
                    field.current?.focus();
                    setTimeout(ask, ASK_AGAIN_MS);
                };
                ask();
            });
            // At once, while the bar still moves, or when it is still.
            if (Settings.get("genosTestTypeLater")) {
                await new Promise((done) => setTimeout(done, 1000));
            }
            const words = String(Settings.get("genosTestQuery") ?? "");
            field.current?.setText(words);
            onType(words);
        },
        () => open.current
    );
    return (now) => {
        open.current = now;
        if (now) opened.current?.();
    };
}
