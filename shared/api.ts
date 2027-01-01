/** Calls to the Genos API: the token is added here, and renewed once when it is refused. */
import { noRoomName } from "./no-room";
import { formBody, type FormFile } from "./form-body";
import { withRefusal } from "./refusal";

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
    init: { method: string; headers: Record<string, string>; body?: string | Uint8Array }
) => Promise<Reply>;

/** An answer that arrives in pieces, from the moment it is asked for. */
export interface Stream {
    /** The server's first word. Rejects when there is none. */
    reply: Promise<Reply>;
    /** Hands on each piece of text. Resolves at the end, and rejects when it breaks off. */
    read(onText: (text: string) => void): Promise<void>;
    /** Ends it now, on the server too. */
    close(): void;
}

export type StreamTransport = (
    url: string,
    init: { method: string; headers: Record<string, string>; body: string }
) => Stream;

export type OpenStream = (path: string, body: unknown) => Stream;

export interface Api {
    get<T>(path: string, query?: Record<string, string | undefined>): Promise<T>;
    post<T>(path: string, body: unknown): Promise<T>;
    put<T>(path: string, body: unknown): Promise<T>;
    delete(path: string, query?: Record<string, string>, body?: unknown): Promise<void>;
}

export interface FileApi extends Api {
    /** Sends a small file in a form, with other fields next to it. */
    putFile<T>(path: string, file: FormFile, fields?: Record<string, string>): Promise<T>;
}

/** Also the routes that change only the fields they are sent. */
export interface PatchApi extends Api {
    patch<T>(path: string, body: unknown): Promise<T>;
}

type FullApi = FileApi & PatchApi;

/** What is sent, and what the server is told that it is. */
interface Body {
    type: string;
    body: string | Uint8Array;
}
const json = (value: unknown): Body | undefined =>
    value === undefined ? undefined : { type: "application/json", body: JSON.stringify(value) };

export function createApi(options: {
    base: string;
    send: Transport;
    token: (options?: { refused?: string }) => Promise<string | null>;
}): FullApi {
    const { base, send, token } = options;

    async function request<T>(method: string, path: string, what?: Body): Promise<T> {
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
                    ...(what ? { "Content-Type": what.type } : {}),
                },
                ...(what ? { body: what.body } : {}),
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
            throw await refusal(reply);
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
        delete: (path, query = {}, body) => request("DELETE", withQuery(path, query), json(body)),
        post: (path, body) => request("POST", path, json(body)),
        put: (path, body) => request("PUT", path, json(body)),
        putFile: (path, file, fields = {}) => request("PUT", path, formBody(fields, file)),
        patch: (path, body) => request("PATCH", path, json(body)),
    };
}

/**
 * The same for an answer that arrives in pieces: the token is renewed once here too.
 */
export function createStreams(options: {
    base: string;
    open: StreamTransport;
    token: (options?: { refused?: string }) => Promise<string | null>;
}): OpenStream {
    return (path, body) => {
        let current: Stream | null = null;
        let closed = false;
        async function start(): Promise<Reply> {
            if (!path.startsWith("/")) throw new ApiError("rejected");
            let access = await options.token();
            for (let attempt = 0; ; attempt += 1) {
                if (closed || !access) throw new ApiError("offline", undefined, false, true);
                current = options.open(`${options.base}${path}`, {
                    method: "POST",
                    headers: {
                        // Not the type of the pieces: the server would refuse to answer in one
                        // that it does not list.
                        Accept: "*/*",
                        Authorization: `Bearer ${access}`,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify(body),
                });
                const reply = await current.reply.catch(() => {
                    throw new ApiError("offline");
                });
                if (reply.status === 401 && attempt === 0) {
                    access = await options.token({ refused: access });
                    continue;
                }
                if (reply.status >= 200 && reply.status < 300) return reply;
                throw await refusal(reply);
            }
        }
        return {
            reply: start(),
            async read(onText) {
                await current?.read(onText).catch(() => {
                    throw new ApiError("offline");
                });
            },
            close() {
                closed = true;
                current?.close();
            },
        };
    };
}

/** The refusals whose code the app acts on: a limit of blocks or reports, a task in the bin, a no. */
const CODED = new Set([403, 409, 410, 429]);
/** Refusals of the calendar routes, which name themselves in `detail`. */
const NAMED = new Set([
    "google_not_connected",
    "google_reauth_required",
    "calendar_scope_missing",
]);

async function refusal(reply: Reply): Promise<ApiError> {
    const { status } = reply;
    // A body can be read once only, and more than one question is asked of it.
    let read: Promise<unknown> | undefined;
    const once: Reply = { status, json: () => (read ??= reply.json()) };
    const error = new ApiError(
        kindOf(status),
        status,
        (status === 403 || status === 404) && (await isApiRefusal(once)),
        false,
        (status === 413 || status === 429) && (await isPlanLimit(once)),
        (status === 413 || status === 507
            ? noRoomName(status, await once.json().catch(() => null))
            : undefined) ??
            (CODED.has(status) ? await codeOf(once) : undefined) ??
            (status === 400 || status === 403 ? await namedOf(once) : undefined)
    );
    // What the content filter found, for the line under what was written.
    return status === 422 ? withRefusal(error, await once.json().catch(() => null)) : error;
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

async function namedOf(reply: Reply): Promise<string | undefined> {
    const body = (await reply.json().catch(() => null)) as { detail?: unknown } | null;
    const said = body?.detail;
    return typeof said === "string" && NAMED.has(said) ? said : undefined;
}

async function codeOf(reply: Reply): Promise<string | undefined> {
    const body = (await reply.json().catch(() => null)) as Record<string, unknown> | null;
    // The first workspace says it under the second name.
    const said = body?.code ?? body?.reason;
    // Used up, or never there: the same name, and the number tells them apart.
    if (said === "huddle_minutes_used" && body?.monthlyMinutes === 0) {
        // Said of the person, who can join what others start; without it, of the whole team.
        return body.needsPlan ? "huddle_only_join" : "huddle_not_in_plan";
    }
    // A huddle uses the minutes of who started it.
    if (said === "huddle_total_minutes_used" && body?.minutesOf) {
        return body.minutesOf === "you" ? "huddle_my_minutes_used" : "huddle_starter_minutes_used";
    }
    return typeof said === "string" ? said : undefined;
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
export function apiUntil(api: FullApi, ended: () => boolean): FullApi {
    const go = async <T>(ask: () => Promise<T>): Promise<T> => {
        if (ended()) throw new ApiError("signed-out", undefined, false, true);
        return ask();
    };
    return {
        get: (path, query) => go(() => api.get(path, query)),
        post: (path, body) => go(() => api.post(path, body)),
        put: (path, body) => go(() => api.put(path, body)),
        putFile: (path, file, fields) => go(() => api.putFile(path, file, fields)),
        patch: (path, body) => go(() => api.patch(path, body)),
        delete: (path, query, body) => go(() => api.delete(path, query, body)),
    };
}
