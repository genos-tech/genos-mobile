/** Where a held message and what belongs to it stand. All in points from the top of the screen. */

/** Between the message and what is above and below it. */
export const MENU_GAP = 10;
/** Less of a long message would not tell which one it is. */
const LEAST = 96;
/** With larger words more is needed for the same of them, but never more than this of the room. */
const MOST_OF_ROOM = 0.45;

const between = (value: number, least: number, most: number) =>
    Math.max(least, Math.min(value, most));

export interface MenuPlace {
    /** The top of the message, moved only as far as needed. */
    top: number;
    /** How much of it is shown. */
    height: number;
    /** From there to where its row is. */
    toRow: (rowTop: number) => number;
}

/** `top` and `bottom` are the edges of what can be used, `row` the top of the row it comes from. */
export function placeMenu({
    top,
    bottom,
    row,
    message,
    above,
    below,
    scale = 1,
}: {
    top: number;
    bottom: number;
    row: number | null;
    message: number;
    above: number;
    below: number;
    /** The person's text size. */
    scale?: number;
}): MenuPlace {
    const first = top + above + MENU_GAP;
    const room = bottom - first - MENU_GAP - below;
    const least = Math.max(LEAST, Math.min(LEAST * scale, (bottom - top) * MOST_OF_ROOM));
    const height = Math.min(message, Math.max(least, room));
    // Nothing to come from: as near to the thumb as it can be.
    const at = between(row ?? bottom, first, Math.max(first, first + room - height));
    return {
        top: at,
        height,
        // A long message can begin above the screen. It comes from the part that was seen.
        toRow: (rowTop) => between(rowTop, top, Math.max(top, bottom - height)) - at,
    };
}
