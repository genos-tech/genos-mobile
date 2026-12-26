/**
 * How things move. Only as the answer to something that changed while the person looks: nothing
 * moves because a screen or a row comes in. All of it is on the UI thread.
 */
import { cubicBezier } from "react-native-reanimated";

export const motion = {
    /** A button under the finger. */
    press: 120,
    /** One thing takes the place of another. */
    change: 180,
    /** Rows close a gap, a message settles. */
    move: 220,
} as const;

/** Fast at first, so that the answer is there at once. */
export const EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);
