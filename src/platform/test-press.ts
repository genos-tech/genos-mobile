/**
 * Lets the simulator job press something it cannot tap, to take a picture of what that opens. Only
 * in a build with the simulator check, which a release refuses.
 */
import { useEffect, useRef } from "react";
import { Settings } from "react-native";

import { markScreenOpened } from "./simulator-check";

/** The screen must have come in first, and then what was opened. */
const MOVES_MS = 1500;
/** A busy simulator can take much longer. It is looked at again, this often and this many times. */
const AGAIN_MS = 500;
const TIMES = 40;

/** Only then is a row told that it is the one to press: a list draws no row again for it. */
export const TEST_PRESSES = process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1";

let pressed = false;
const after: (() => void)[] = [];

/** What happens to the open screen once the job's press is done. */
export const afterTestPress = (happens: () => void) => void after.push(happens);

/**
 * Does once what the button does, if the job asked for `name`. Null until the button is there.
 * `still`: whether what it opened is there when the picture is due. If not, the job fails.
 */
export function useTestPress(
    name: string,
    /** May return a promise: the press is done when that is. */
    press: (() => unknown) | null,
    still?: () => boolean
): void {
    const latest = useRef({ press, still });
    useEffect(() => {
        latest.current = { press, still };
    }, [press, still]);
    const there = press !== null;
    useEffect(() => {
        if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK !== "1" || !there || pressed) return;
        if (Settings.get("genosTestPress") !== name) return;
        const timer = setTimeout(() => {
            pressed = true;
            const done = () => {
                after.forEach((happens) => happens());
                const look = (left: number) => {
                    if (latest.current.still?.() ?? true) markScreenOpened(name);
                    else if (left) setTimeout(() => look(left - 1), AGAIN_MS);
                };
                setTimeout(() => look(TIMES), MOVES_MS);
            };
            const going = latest.current.press?.();
            if (going instanceof Promise) void going.then(done);
            else done();
        }, MOVES_MS);
        return () => clearTimeout(timer);
    }, [name, there]);
}
