/** Calls to the Genos API: the token is added here, and renewed once when it is refused. */
export type ApiErrorKind =
    | "signed-out"
    | "offline"
    | "forbidden"
    | "not-found"
    | "server"
    | "rejected";

export class ApiError extends Error {
    override name = "ApiError";
    constructor(
        readonly kind: ApiErrorKind,
        readonly status?: number,
        /** A 403 or 404 that genos-api wrote itself, not something between the app and it. */
        readonly fromApi = false,
        /** The request did not leave the app, or was turned away at the door. */
        readonly unsent = false,
        /** The plan has no room for more of this. */
        readonly limitReached = false,
        /** genos-api's own name for what happened, read where the app acts on it. */
        readonly code?: string
    ) {
        // No address and no answer text: both can hold personal data.
        super(`API call failed: ${kind}`);
    }
}

export interface Reply {
    status: number;
    json(): Promise<unknown>;
    header?(name: string): string | null;
}

/** The platform's way of sending a request. It rejects when there is no answer. */
export type Transport = (
    url: string,
    init: { method: string; headers: Record<string, string>; body?: string }
) => Promise<Reply>;

export interface Api {
    get<T>(path: string, query?: Record<string, string | undefined>): Promise<T>;
    post<T>(path: string, body: unknown): Promise<T>;
    put<T>(path: string, body: unknown): Promise<T>;
    delete(path: string, query?: Record<string, string>, body?: unknown): Promise<void>;
}

export function createApi(options: {
    base: string;
    send: Transport;
    token: (options?: { refused?: string }) => Promise<string | null>;
}): Api {
    const { base, send, token } = options;

    async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
        // The token goes to the configured server only.
        if (!path.startsWith("/")) throw new ApiError("rejected");
        let access = await token();
        for (let attempt = 0; ; attempt += 1) {
            // No token while signed in means the renewal could not be done now.
            if (!access) throw new ApiError("offline", undefined, false, true);
            const reply = await send(`${base}${path}`, {
                method,
                headers: {
                    Accept: "application/json",
                    Authorization: `Bearer ${access}`,
                    ...(body === undefined ? {} : { "Content-Type": "application/json" }),
                },
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            }).catch(() => {
                throw new ApiError("offline");
            });
            if (reply.status === 401 && attempt === 0) {
                access = await token({ refused: access });
                continue;
            }
            if (reply.status === 204) return undefined as T;
            if (reply.status >= 200 && reply.status < 300) {
                try {
                    return (await reply.json()) as T;
                } catch {
                    throw new ApiError("server", reply.status);
                }
            }
            const { status } = reply;
            throw new ApiError(
                kindOf(status),
                status,
                (status === 403 || status === 404) && (await isApiRefusal(reply)),
                false,
                (status === 413 || status === 429) && (await isPlanLimit(reply)),
                status === 410 ? await codeOf(reply) : undefined
            );
        }
    }

    const withQuery = (path: string, query: Record<string, string | undefined>) => {
        const parts = Object.entries(query)
            .filter((entry): entry is [string, string] => entry[1] !== undefined)
            .map(([key, value]) => `${key}=${encodeURIComponent(value)}`);
        return parts.length ? `${path}?${parts.join("&")}` : path;
    };

    return {
        get: (path, query = {}) => request("GET", withQuery(path, query)),
        delete: (path, query = {}, body) => request("DELETE", withQuery(path, query), body),
        post: (path, body) => request("POST", path, body),
        put: (path, body) => request("PUT", path, body),
    };
}

/**
 * genos-api refuses with `{"detail": "..."}` and nothing else. A proxy or a hosting platform
 * answers with a page, nothing, or JSON of another shape.
 */
async function isApiRefusal(reply: Reply): Promise<boolean> {
    const body = (await reply.json().catch(() => null)) as Record<string, unknown> | null;
    // Older routes say it under the second name.
    const said = body?.detail ?? body?.error;
    return typeof said === "string" && Object.keys(body!).length === 1;
}

async function isPlanLimit(reply: Reply): Promise<boolean> {
    const body = (await reply.json().catch(() => null)) as { limit_reached?: unknown } | null;
    return body?.limit_reached === true;
}

async function codeOf(reply: Reply): Promise<string | undefined> {
    const body = (await reply.json().catch(() => null)) as { code?: unknown } | null;
    return typeof body?.code === "string" ? body.code : undefined;
}

function kindOf(status: number): ApiErrorKind {
    if (status === 401) return "signed-out";
    if (status === 403) return "forbidden";
    if (status === 404) return "not-found";
    return status >= 500 || status === 429 || status === 408 ? "server" : "rejected";
}

/**
 * `api` for one sign-in. Once `ended` says so no request leaves any more, also not the next step of
 * something that began before: its token would be that of whoever signed in since.
 */
export function apiUntil(api: Api, ended: () => boolean): Api {
    const go = async <T>(ask: () => Promise<T>): Promise<T> => {
        if (ended()) throw new ApiError("signed-out", undefined, false, true);
        return ask();
    };
    return {
        get: (path, query) => go(() => api.get(path, query)),
        post: (path, body) => go(() => api.post(path, body)),
        put: (path, body) => go(() => api.put(path, body)),
        delete: (path, query, body) => go(() => api.delete(path, query, body)),
    };
}
