/**
 * The one web view that the app keeps and sends from page to page (MIP-3847): what the app and the
 * web app say about it, besides what is in `web-part.ts`. The web app's side is `KeptPage`.
 *
 * - The app numbers each page it asks for: `kept=<visit>` in the address.
 * - The page puts that number (`visit`) in everything it says, so that a late word of the page
 *   before is not taken for the new one.
 * - `ready` with `listening` says that the page can be sent on, with `open`. A web app that says
 *   `ready` without a number cannot: every screen then has a view of its own, as before.
 * - `ready` with `failed` says that code did not arrive: the view is built anew when it is free.
 */
import type { Reader } from "./web-address";

/** A note's copy on the phone, as the page draws it while it loads the note itself (MIP-4015). */
export interface StoredNote {
    title: string;
    body: unknown[];
}

/**
 * `open` sends the kept view to another page of the web app, by path. `copy` answers the
 * `copy-wanted` of the page with that visit number.
 */
export type ToKeptWeb =
    | { type: "open"; path: string }
    | ({ type: "copy"; visit: number } & StoredNote);

/** What a message of a kept view says besides its own words. */
export interface KeptWords {
    /** Null: the web app does not number its pages. */
    visit: number | null;
    listening: boolean;
    failed: boolean;
}

/** `data` is a message that `parseFromWeb` has already taken. */
export function readKeptWords(data: string): KeptWords {
    const { visit, listening, failed } = JSON.parse(data) as Record<string, unknown>;
    return {
        visit: Number.isSafeInteger(visit) ? (visit as number) : null,
        listening: listening === true,
        failed: failed === true,
    };
}

export const keptPath = (path: string, visit: number): string =>
    `${path}${path.includes("?") ? "&" : "?"}kept=${visit}`;

/** Where the view waits when no screen has it: nothing of anybody is shown there. */
export const idlePath = ({ teamId, language }: Reader): string =>
    `/app/idle?team=${encodeURIComponent(teamId)}&lang=${encodeURIComponent(language)}`;
