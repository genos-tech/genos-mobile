/**
 * The system's own list of choices, from the bottom of the screen. Android has none that takes more
 * than three, so the app draws it (`components/android-sheet.tsx`).
 */
import { ActionSheetIOS, Platform } from "react-native";

import { ask } from "./android-sheet";

export interface Choice {
    title: string;
    run: () => void;
    destructive?: boolean;
    /** Android only: this one is set now, or cannot be chosen now. */
    checked?: boolean;
    disabled?: boolean;
}

export function choose(title: string, choices: Choice[], cancel: string): void {
    if (Platform.OS === "ios") {
        const destructive = choices.findIndex((choice) => choice.destructive);
        ActionSheetIOS.showActionSheetWithOptions(
            {
                title,
                options: [...choices.map((choice) => choice.title), cancel],
                cancelButtonIndex: choices.length,
                ...(destructive >= 0 && { destructiveButtonIndex: destructive }),
            },
            (index) => choices[index]?.run()
        );
        return;
    }
    ask({ kind: "list", title, items: choices, cancel });
}
