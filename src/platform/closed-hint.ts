import { useState } from "react";
import { Platform, Settings } from "react-native";

const KEY = "genosCalendarHintClosed";

/**
 * Whether the person closed the hint about connecting a calendar, and how to close it. It stays
 * closed on this phone, whichever team is open and also after a sign-out.
 */
export function useCalendarHintClosed(): [boolean, () => void] {
    // Android has no `Settings`: there it stays closed only while the app runs.
    const [closed, setClosed] = useState(() => Platform.OS === "ios" && !!Settings.get(KEY));
    return [
        closed,
        () => {
            setClosed(true);
            if (Platform.OS === "ios") Settings.set({ [KEY]: true });
        },
    ];
}
