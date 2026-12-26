import type { Api } from "./api";

/**
 * The same `api`, on which a question that two parts of the app ask right after each other goes
 * out once. Only for answers that are the same for both, such as the server's switches.
 */
export function askOnce(api: Api, path: string, forMs = 10_000, now = Date.now): Api {
    let last: { at: number; answer: Promise<unknown> } | null = null;
    return {
        ...api,
        get<T>(asked: string, query?: Record<string, string | undefined>): Promise<T> {
            if (asked !== path || query) return api.get<T>(asked, query);
            const before = last;
            // Handed on once: who asks a third time wants to know what it is by then.
            last = null;
            if (before && now() - before.at < forMs) return before.answer as Promise<T>;
            const mine = { at: now(), answer: api.get<T>(path) };
            last = mine;
            // No answer is not kept: the next one asks again.
            mine.answer.catch(() => {
                if (last === mine) last = null;
            });
            return mine.answer;
        },
    };
}
