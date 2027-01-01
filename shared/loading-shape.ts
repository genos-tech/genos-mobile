/**
 * The outlines of "Taking shape", the one waiting look: the bars of the screen being opened, before
 * its words are. The web app draws the same numbers for the pages shown inside this app
 * (`features/webPart/appWaiting.ts`), so nothing moves when the page takes over. Change both.
 */

/** A part of the width of the outline, or points. A `space` is room with nothing in it. */
export type Width = number | `${number}%`;
export type Piece = Width | { space: Width };

export interface Line {
    height: number;
    radius: number;
    /** The room under the line. */
    after: number;
    pieces: readonly Piece[];
}

/** A line of text, round at its ends. */
const text = (width: Width, after = 14, height = 14): Line => ({
    height,
    radius: height / 2,
    after,
    pieces: [width],
});

const line = (height: number, radius: number, after: number, ...pieces: Piece[]): Line => ({
    height,
    radius,
    after,
    pieces,
});

const times = <T>(count: number, value: T): T[] => Array.from({ length: count }, () => value);

/** Two columns of a board, the second one only peeking in. */
const card = line(88, 12, 12, "74%", "22%");

export const LOADING_SHAPES = {
    note: [
        text("66%", 22, 26),
        text("100%"),
        text("92%"),
        text("74%", 36),
        line(112, 12, 26, "100%"),
        text("96%"),
        text("58%"),
    ],
    description: [
        text("100%"),
        text("92%"),
        text("74%", 30),
        ...["62%", "78%", "54%"].map((width) => line(16, 4, 16, 16, width as Width)),
        text("88%"),
        text("52%"),
    ],
    board: [line(18, 9, 16, "34%", { space: "40%" }, "18%"), ...times(3, card)],
    project: [
        text("40%", 18, 22),
        line(30, 15, 20, 72, 72, 72),
        ...["74%", "58%", "82%", "64%", "70%", "52%"].map((width) =>
            line(22, 11, 22, 22, width as Width)
        ),
    ],
    dashboard: [
        line(64, 12, 10, "48%", "48%"),
        line(64, 12, 26, "48%", "48%"),
        text("36%", 18, 18),
        ...["72%", "60%", "80%", "56%"].map((width) => line(18, 4, 18, 18, width as Width)),
    ],
    settings: [
        text("28%", 12),
        ...times(2, line(44, 12, 2, "100%")),
        line(44, 12, 24, "100%"),
        text("34%", 12, 14),
        ...times(3, line(44, 12, 2, "100%")),
    ],
    /** A sheet that waits for what it needs: one field and a row of chips. */
    sheet: [line(44, 12, 14, "100%"), line(32, 16, 0, 76, 76, 76)],
} satisfies Record<string, readonly Line[]>;

export type LoadingShape = keyof typeof LOADING_SHAPES;

/** How long one pass of the light takes, and one breath of the mark. */
export const SWEEP_MS = 1_500;
export const BREATH_MS = 1_800;

/**
 * Where a motion stands now, counted by the clock. The app and the web page inside it then move
 * together, so the light does not jump when one takes over from the other.
 */
export const startedAgo = (period: number, now = Date.now()): number => -(now % period);

/** The outline for a page of the web app, by its path (`web-address.ts`). */
export function pageShape(path: string): LoadingShape {
    const [address = "", query = ""] = path.split("?");
    const view = /(?:^|&)view=([a-z]+)(?:&|$)/.exec(query)?.[1];
    if (view === "description" || view === "board") return view;
    // A project's setup is a list of rows, as the settings are.
    if (view === "setup" || address.startsWith("/app/workspace/settings")) return "settings";
    if (address.startsWith("/app/workspace/notes/")) return "note";
    return address.startsWith("/app/workspace/tasks/project/") ? "project" : "dashboard";
}
