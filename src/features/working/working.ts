/**
 * The one way to say that something the person asked for is on its way to the server. A button or
 * a row that stays on the screen shows it itself (`busy`). Everything else, such as what was
 * tapped in a system menu or in a question, goes through here:
 *
 *     await working("deleting", () => server.remove(id));
 *
 * Only the wait goes in, never a question to the person: the sign stands over the whole screen and
 * takes the taps, so a second one cannot run it twice. A failure is the caller's to say.
 * `__tests__/working-actions.test.ts` holds the list of all actions and which of the two each has.
 */
import { useSyncExternalStore } from "react";

export type Doing =
    | "adding"
    | "creating"
    | "deleting"
    | "preparing"
    | "removing"
    | "saving"
    | "working";

export interface Job {
    id: number;
    doing: Doing;
}

const NONE: readonly Job[] = [];
let jobs = NONE;
let made = 0;
const listeners = new Set<() => void>();
const set = (next: readonly Job[]) => {
    jobs = next;
    listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};

export async function working<T>(doing: Doing, work: () => Promise<T>): Promise<T> {
    const job = { id: (made += 1), doing };
    set([...jobs, job]);
    try {
        return await work();
    } finally {
        set(jobs.filter((one) => one !== job));
    }
}

/** The one that was asked for last. */
export const useWorking = (): Job | null =>
    useSyncExternalStore(subscribe, () => jobs.at(-1) ?? null);
