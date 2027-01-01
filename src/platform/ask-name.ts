/**
 * The system's own question for one line of text. Android has none, so the app draws it
 * (`components/android-sheet.tsx`).
 */
import { Alert, Platform } from "react-native";

import { ask } from "./android-sheet";

export function askName({
    title,
    value = "",
    save,
    cancel,
    done,
}: {
    title: string;
    value?: string;
    /** The words of the button that keeps it. */
    save: string;
    cancel: string;
    done: (name: string) => void;
}) {
    const keep = (typed = "") => {
        const name = typed.trim().slice(0, 255);
        if (name && name !== value) done(name);
    };
    if (Platform.OS !== "ios") {
        ask({ kind: "line", title, value, save, cancel, done: keep });
        return;
    }
    Alert.prompt(
        title,
        undefined,
        [
            { text: cancel, style: "cancel" },
            {
                text: save,
                onPress: keep,
            },
        ],
        "plain-text",
        value
    );
}
