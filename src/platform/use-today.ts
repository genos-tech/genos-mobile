import { useEffect, useState } from "react";
import { AppState } from "react-native";

const startOfDay = () => new Date().setHours(0, 0, 0, 0);

/**
 * A moment of the current day. It changes at midnight and when the app comes back on another day,
 * so "9:38" becomes "Yesterday" without anything else happening.
 */
export function useToday(): number {
    const [day, setDay] = useState(startOfDay);
    useEffect(() => {
        const next = new Date(day);
        next.setDate(next.getDate() + 1);
        const timer = setTimeout(() => setDay(startOfDay()), next.getTime() - Date.now());
        const subscription = AppState.addEventListener("change", () => setDay(startOfDay()));
        return () => {
            clearTimeout(timer);
            subscription.remove();
        };
    }, [day]);
    return day;
}
