/**
 * Lets the simulator job press something it cannot tap, to take a picture of what that opens. Only
 * in a build with the simulator check, which a release refuses.
 */
import { useEffect, useRef } from "react";
import { Settings } from "react-native";

import { markScreenOpened } from "./simulator-check";

/** The screen must have come in first, and then what was opened. */
const MOVES_MS = 1500;

let pressed = false;

/** Does once what the button does, if the job asked for `name`. Null until the button is there. */
export function useTestPress(name: string, press: (() => void) | null): void {
    const latest = useRef(press);
    useEffect(() => {
        latest.current = press;
    }, [press]);
    const there = press !== null;
    useEffect(() => {
        if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK !== "1" || !there || pressed) return;
        if (Settings.get("genosTestPress") !== name) return;
        const timer = setTimeout(() => {
            pressed = true;
            latest.current?.();
            setTimeout(() => markScreenOpened(name), MOVES_MS);
        }, MOVES_MS);
        return () => clearTimeout(timer);
    }, [name, there]);
}
