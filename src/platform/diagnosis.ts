/** DIAGNOSIS, temporary: which layout events of the chats screen arrive. */
import { useEffect, useLayoutEffect, useRef } from "react";
import { Settings } from "react-native";

const on = process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1";
const counts: Record<string, number> = {};
const started = Date.now();

export function sawLayout(view: string) {
    if (!on) return;
    counts[view] = (counts[view] ?? 0) + 1;
    Settings.set({ [`diag-${view}`]: `${counts[view]}x,${Date.now() - started}ms` });
}

export function useDiagnosis() {
    const ref = useRef<any>(null);
    useLayoutEffect(() => {
        if (!on) return;
        ref.current?.measure((_x: number, _y: number, width: number, height: number) => {
            Settings.set({ "diag-1-measured-at-commit": `${width}x${height}` });
        });
    }, []);
    useEffect(() => {
        if (!on) return;
        Settings.set({
            "diag-0-mounted": `expects ${String(Settings.get("genosExpectedScreen"))},${Date.now() - started}ms`,
        });
        const timer = setTimeout(() => {
            ref.current?.measure((_x: number, _y: number, width: number, height: number) => {
                Settings.set({ "diag-2-measured-later": `${width}x${height}` });
            });
        }, 3000);
        return () => clearTimeout(timer);
    }, []);
    return ref;
}
