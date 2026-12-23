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
        readonly fromApi = false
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
            if (!access) throw new ApiError("offline");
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
            if (reply.status >= 200 && reply.status < 300) {
                try {
                    return (await reply.json()) as T;
                } catch {
                    throw new ApiError("server", reply.status);
                }
            }
            const refused = reply.status === 403 || reply.status === 404;
            throw new ApiError(
                kindOf(reply.status),
                reply.status,
                refused && (await isApiRefusal(reply))
            );
        }
    }

    return {
        get: (path, query = {}) => {
            const parts = Object.entries(query)
                .filter((entry): entry is [string, string] => entry[1] !== undefined)
                .map(([key, value]) => `${key}=${encodeURIComponent(value)}`);
            return request("GET", parts.length ? `${path}?${parts.join("&")}` : path);
        },
        post: (path, body) => request("POST", path, body),
    };
}

/**
 * genos-api refuses with `{"detail": "..."}` and nothing else. A proxy or a hosting platform
 * answers with a page, nothing, or JSON of another shape.
 */
async function isApiRefusal(reply: Reply): Promise<boolean> {
    const body = (await reply.json().catch(() => null)) as { detail?: unknown } | null;
    return typeof body?.detail === "string" && Object.keys(body).length === 1;
}

function kindOf(status: number): ApiErrorKind {
    if (status === 401) return "signed-out";
    if (status === 403) return "forbidden";
    if (status === 404) return "not-found";
    return status >= 500 || status === 429 || status === 408 ? "server" : "rejected";
}
