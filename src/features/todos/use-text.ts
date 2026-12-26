import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

/** After the last letter. Closing the field, the sheet or the app keeps it at once. */
const REST_MS = 600;

/**
 * What is typed in a field that has no button to save. While someone types, the field shows that
 * and not what comes from elsewhere.
 */
export function useText(value: string, save: (text: string) => void) {
    const [typed, setTyped] = useState<string | null>(null);
    const waiting = useRef<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const latest = useRef(save);
    useEffect(() => {
        latest.current = save;
    }, [save]);
    const [keep] = useState(() => () => {
        clearTimeout(timer.current);
        const text = waiting.current;
        waiting.current = null;
        if (text !== null) latest.current(text);
    });
    useEffect(() => {
        const listening = AppState.addEventListener("change", (state) => {
            if (state !== "active") keep();
        });
        return () => {
            listening.remove();
            keep();
        };
    }, [keep]);
    return {
        value: typed ?? value,
        onChangeText(text: string) {
            setTyped(text);
            waiting.current = text;
            clearTimeout(timer.current);
            timer.current = setTimeout(keep, REST_MS);
        },
        onBlur() {
            keep();
            setTyped(null);
        },
    };
}
