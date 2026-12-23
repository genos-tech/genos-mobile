/** Where the person is in signing in. In memory only: a restart begins again at the form. */
import { useSyncExternalStore } from "react";

import type { Refused } from "@shared/app-session";

export interface SignInFlow {
    /** The password was right: the server's token for the second step. */
    pending: string | null;
    /** What the sign-in form has to say. */
    refused: Refused | null;
    /** After a browser sign-in: the person has not yet seen which account it was. */
    showAccount: boolean;
}

const START: SignInFlow = { pending: null, refused: null, showAccount: false };

let current = START;
const listeners = new Set<() => void>();

export const flow = {
    get: () => current,
    set(change: Partial<SignInFlow>) {
        current = { ...current, ...change };
        listeners.forEach((listener) => listener());
    },
    reset: () => flow.set(START),
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};

export const useFlow = () => useSyncExternalStore(subscribe, flow.get);
