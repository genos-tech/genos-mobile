/**
 * The invitation whose link was tapped, until the person sees which team it is for: that may be
 * after signing in, or after making an account. Only in memory, and in no address of a screen.
 */
import { useSyncExternalStore } from "react";

let waiting: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};
function set(token: string | null) {
    waiting = token;
    listeners.forEach((listener) => listener());
}

export const holdInvitation = (token: string): void => set(token);

export const waitingInvitation = (): string | null => waiting;

export const useInvitation = (): string | null => useSyncExternalStore(subscribe, () => waiting);

/** It is on the screen now, and does not open a second time. */
export const invitationShown = (): void => set(null);
