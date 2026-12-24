/**
 * The app's way of sending a request to the Genos servers. No answer is kept by the system: the
 * native part `WebCacheOff` sees to that, because `fetch` ignores the option `cache` here.
 */
import type { Transport } from "@shared/api";

const LONGEST_MS = 30_000;

export const send: Transport = async (url, init) => {
    const giveUp = new AbortController();
    // The system has no time limit of its own here. The answer's text counts too.
    const timer = setTimeout(() => giveUp.abort(), LONGEST_MS);
    try {
        const reply = await fetch(url, {
            ...init,
            // The system would keep and send cookies by default. The app has its own session.
            credentials: "omit",
            // A token or password is never carried on to another address.
            redirect: "error",
            signal: giveUp.signal,
        });
        const text = await reply.text();
        return {
            status: reply.status,
            json: async () => JSON.parse(text) as unknown,
            header: (name) => reply.headers.get(name),
        };
    } finally {
        clearTimeout(timer);
    }
};
