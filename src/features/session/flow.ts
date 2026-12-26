/** Where the person is in signing in. In memory only: a restart begins again at the form. */
import { useSyncExternalStore } from "react";

import type { AppleSignup, Refused } from "@shared/app-session";

/** A sign-in with Apple that waits for the terms. */
export interface Signup extends AppleSignup {
    name: string;
}

export interface SignInFlow {
    /** The password was right: the server's token for the second step. */
    pending: string | null;
    /** The second step can also be done with a passkey. */
    passkeyStep: boolean;
    /** What the sign-in form has to say. */
    refused: Refused | null;
    /** The server offers Sign in with Apple. */
    apple: boolean;
    /** The server offers signing in with a passkey, and this build may. */
    passkey: boolean;
    signup: Signup | null;
}

const START: SignInFlow = {
    pending: null,
    passkeyStep: false,
    refused: null,
    apple: false,
    passkey: false,
    signup: null,
};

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
