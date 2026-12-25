/** A stand-in for the server's assistant: a test says what it answers, piece by piece. */
import type { Reply, Stream, StreamTransport } from "@shared/api";

export interface Asked {
    path: string;
    body: Record<string, unknown>;
    token: string;
    /** Takes the question, or refuses it. */
    take(status?: number, body?: unknown, sessionId?: string): Promise<void>;
    say(...events: Record<string, unknown>[]): Promise<void>;
    /** Text as it comes over the line, which may end anywhere. */
    piece(text: string): Promise<void>;
    end(): Promise<void>;
    /** There is no network any more. */
    drop(): Promise<void>;
    closed: boolean;
}

/** Everything that was waiting for an answer goes on. */
const settle = async () => {
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};

export function askServer() {
    const asked: Asked[] = [];
    const open: StreamTransport = (url, init): Stream => {
        let onText: (text: string) => void = () => {};
        const reply = Promise.withResolvers<Reply>();
        const all = Promise.withResolvers<void>();
        all.promise.catch(() => {});
        const one: Asked = {
            path: new URL(url).pathname,
            body: JSON.parse(init.body) as Record<string, unknown>,
            token: init.headers.Authorization!,
            closed: false,
            take(status = 200, body = {}, sessionId) {
                reply.resolve({
                    status,
                    json: async () => body,
                    header: (name) => (name === "X-Genos-Session" ? (sessionId ?? null) : null),
                });
                return settle();
            },
            say: (...events) =>
                one.piece(events.map((event) => `${JSON.stringify(event)}\n`).join("")),
            piece(text) {
                onText(text);
                return settle();
            },
            end() {
                all.resolve();
                return settle();
            },
            drop() {
                reply.reject(new Error("network"));
                all.reject(new Error("network"));
                return settle();
            },
        };
        asked.push(one);
        return {
            reply: reply.promise,
            read(listener) {
                onText = listener;
                return all.promise;
            },
            close() {
                one.closed = true;
                void one.drop();
            },
        };
    };
    return { open, asked, settle, last: () => asked.at(-1)! };
}
