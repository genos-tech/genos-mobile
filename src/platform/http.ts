/**
 * The app's way of sending a request to the Genos servers. No answer is kept by the system: the
 * native part `WebCacheOff` sees to that, because `fetch` ignores the option `cache` here.
 */
import type { StreamTransport, Transport } from "@shared/api";

const LONGEST_MS = 30_000;

const SAFE = {
    // The system would keep and send cookies by default. The app has its own session.
    credentials: "omit",
    // A token or password is never carried on to another address.
    redirect: "error",
} as const;

export const send: Transport = async (url, init) => {
    const giveUp = new AbortController();
    // The system has no time limit of its own here. The answer's text counts too.
    const timer = setTimeout(() => giveUp.abort(), LONGEST_MS);
    try {
        const reply = await fetch(url, {
            ...init,
            // The types of React Native do not know that its `fetch` takes bytes as they are.
            body: init.body as string | undefined,
            ...SAFE,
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

/** A public file as text, asked for with nothing of the person. Throws on anything but success. */
export async function fetchText(url: string): Promise<string> {
    const giveUp = new AbortController();
    const timer = setTimeout(() => giveUp.abort(), LONGEST_MS);
    try {
        const reply = await fetch(url, { ...SAFE, signal: giveUp.signal });
        if (!reply.ok) throw new Error(`fetch: ${reply.status}`);
        return await reply.text();
    } finally {
        clearTimeout(timer);
    }
}

/**
 * An answer that arrives in pieces. It has no time limit here, because a long answer is a good
 * one: whoever reads it closes it when nothing comes any more.
 */
export const openStream: StreamTransport = (url, init) => {
    const stop = new AbortController();
    const asked = fetch(url, { ...init, ...SAFE, signal: stop.signal });
    return {
        reply: asked.then((reply) => ({
            status: reply.status,
            json: () => reply.json() as Promise<unknown>,
            header: (name) => reply.headers.get(name),
        })),
        async read(onText) {
            const reader = (await asked).body?.getReader();
            if (!reader) throw new Error("No body");
            // A letter of several bytes can be cut in two. The decoder keeps the first half.
            const decoder = new TextDecoder();
            for (;;) {
                const { done, value } = await reader.read();
                const text = done ? decoder.decode() : decoder.decode(value, { stream: true });
                if (text) onText(text);
                if (done) return;
            }
        },
        close: () => stop.abort(),
    };
};
