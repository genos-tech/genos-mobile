/**
 * Pictures and files of messages on this device: each is fetched once, kept in one folder, and
 * known by its address. The session goes only to our own server's files.
 */
import { type FileKind, fileKind, HEAD_BYTES } from "./file-kind";

export type FileProblem = "offline" | "gone" | "too-large" | "failed";

export interface OpenedFile extends FileKind {
    /** Where it is on this device. */
    uri: string;
}

export type FileState =
    | { status: "none" }
    /** `done` is from 0 to 1, or null while that is not known. */
    | { status: "loading"; done: number | null }
    | { status: "ready"; file: OpenedFile }
    | { status: "failed"; problem: FileProblem };

export interface Download {
    /**
     * Status 0 when there was no answer. `variant` is what the server says it sent when it was
     * asked for a width: the answer's `X-Media-Variant`.
     */
    answer: Promise<{ status: number; problem: string; variant?: string }>;
    cancel(): void;
}

/** The platform's way of saving an address to a file. It must refuse to follow a redirect. */
export type Downloader = (options: {
    url: string;
    headers: Record<string, string>;
    to: string;
    /** Bytes. Anything larger ends as "too-large". */
    most: number;
    onProgress: (done: number) => void;
    /**
     * Nobody is waiting for it: not over mobile data, a personal hotspot or with Low Data Mode
     * on. There it ends as a problem with the network.
     */
    spare?: boolean;
}) => Download;

/** One folder of the app, with one place for each key. */
export interface FileFolder {
    /** Its finished file, if there is one. */
    find(key: string): string | null;
    /** Makes the place and says where to save what is still on its way. */
    begin(key: string): string;
    /** Gives what was saved its name. */
    finish(key: string, fileName: string): string;
    remove(key: string): void;
    copy(from: string, to: string): void;
    clear(): void;
    /** Removes the oldest until it holds no more than this. */
    trim(most: number): void;
    /** Bytes of a finished file. */
    size(uri: string): number;
    /** Whether a finished file is still there: the system may have deleted it. */
    has(uri: string): boolean;
    /** The first bytes of a file. */
    head(uri: string, length: number): Promise<Uint8Array>;
}

const MB = 1024 * 1024;
/** A picture larger than this is loaded only when the person asks for it. */
const MOST_BY_ITSELF = 25 * MB;
/** Above what the server takes from anybody. */
const MOST = 100 * MB;
const MOST_KEPT = 230 * MB;
/** After this many new bytes the folder is trimmed again. */
const TRIM_EACH = 20 * MB;
const AT_ONCE = 3;
/**
 * A picture in a chat is drawn small, so our server is asked for a copy this wide, the only width
 * it has. It may send the picture itself: it says which.
 */
const SMALL = 800;
const copyOf = (url: string) => `${url}?w=${SMALL}`;

const NONE: FileState = { status: "none" };

/**
 * Where a file in a message really is, or null when it is not one that the app fetches. Ours are
 * under /media/ of the server this build talks to; its address may be written with http or with no
 * server at all. GIFs come from the service the web's GIF search uses, without the session.
 */
export function sourceOf(
    address: string,
    base: string | null
): { url: string; own: boolean } | null {
    const plain = address.trim().split("#")[0]!;
    if (!plain || /[\u0000-\u0020\u007f\\]/.test(plain)) return null;
    const [, scheme, host = "", path = ""] =
        /^(?:(https?):\/\/([^/?#@]+))?(\/?[^?]*)/i.exec(plain) ?? [];
    if (scheme && /^https:/i.test(plain) && /^([a-z0-9-]+\.)*giphy\.com$/i.test(host)) {
        // Built again from what was checked: the server is the host, and nothing else.
        const rest = plain.slice(`${scheme}://${host}`.length);
        return rest.startsWith("/") ? { url: `https://${host}${rest}`, own: false } : null;
    }
    const server = /^(https?:\/\/([^/]+))/.exec(base ?? "");
    if (!server || (scheme && host.toLowerCase() !== server[2]!.toLowerCase())) return null;
    // A bare storage path, as some answers have it.
    const file = scheme || path.startsWith("/") ? path : `/media/${path}`;
    let read: string;
    try {
        read = decodeURIComponent(file);
    } catch {
        return null;
    }
    if (!read.startsWith("/media/") || /(^|\/)\.{1,2}(\/|$)|\/\/|[\\?#]|:/.test(read)) return null;
    return { url: server[1]! + file, own: true };
}

export interface FilesOptions {
    base: string | null;
    token: (options?: { refused?: string }) => Promise<string | null>;
    download: Downloader;
    folder: FileFolder;
    /** A name for an address that says nothing about it and fits a folder. */
    keyOf: (url: string) => Promise<string>;
    onError?: (error: unknown) => void;
}

interface Job {
    url: string;
    /** For a smaller copy, the address of the picture itself. */
    whole?: string;
    own: boolean;
    name: string;
    byItself: boolean;
    /** Fetched ahead of any screen, so only over a connection that costs nothing. */
    spare: boolean;
    /** A screen wants it after all: a try that was held back is made again without that. */
    retry?: boolean;
    /** Why the last try did not bring it. */
    problem?: FileProblem;
    started: boolean;
    /** The folder was emptied under it. */
    again?: boolean;
    done: Promise<OpenedFile | null>;
    end: (file: OpenedFile | null) => void;
}

export type Files = ReturnType<typeof createFiles>;

export function createFiles(options: FilesOptions) {
    const { base, token, download, folder, keyOf, onError = () => {} } = options;
    const states = new Map<string, FileState>();
    const jobs = new Map<string, Job>();
    let running = 0;
    const transfers = new Set<Download>();
    const listeners = new Set<() => void>();
    /** Fetched since the folder was last trimmed. The first fetch of a run trims it. */
    let added = TRIM_EACH;
    let stopped = false;

    /** Where an address is fetched, also as the smaller copy where there is one. */
    function place(address: string, small: boolean) {
        const source = sourceOf(address, base);
        if (!source) return null;
        const { url, own } = source;
        return small && own
            ? { url: copyOf(url), whole: url, own }
            : { url, whole: undefined, own };
    }

    /** The whole picture does where its copy was wanted. Never the other way round. */
    function stateOf({ url, whole }: { url: string; whole?: string }): FileState {
        const state = states.get(url);
        if (state?.status === "ready" || !whole) return state ?? NONE;
        const full = states.get(whole);
        return full?.status === "ready" ? full : (state ?? NONE);
    }

    function set(url: string, state: FileState) {
        states.set(url, state);
        listeners.forEach((listener) => listener());
    }

    function forget(which: (state: FileState) => boolean) {
        for (const [url, state] of states) if (which(state)) states.set(url, NONE);
        listeners.forEach((listener) => listener());
    }

    async function fetchInto(
        job: Job,
        to: string
    ): Promise<{ problem: FileProblem | null; variant?: string }> {
        let access = job.own ? await token() : null;
        for (let attempt = 0; ; attempt += 1) {
            if (job.own && !access) return { problem: "offline" };
            // A sign-out while the token was fetched.
            if (stopped) return { problem: "failed" };
            const transfer = download({
                url: job.url,
                headers: access ? { Authorization: `Bearer ${access}` } : {},
                to,
                most: job.byItself ? MOST_BY_ITSELF : MOST,
                spare: job.spare,
                onProgress: (done) => {
                    if (jobs.get(job.url) === job && !job.spare) {
                        set(job.url, { status: "loading", done });
                    }
                },
            });
            transfers.add(transfer);
            const { status, problem, variant } = await transfer.answer.finally(() =>
                transfers.delete(transfer)
            );
            if (problem === "too-large") return { problem: "too-large" };
            if (problem === "network") return { problem: "offline" };
            if (problem) return { problem: "failed" };
            if (status === 401 && access && attempt === 0) {
                access = await token({ refused: access });
                continue;
            }
            if (status >= 200 && status < 300) return { problem: null, variant };
            const gone = status === 403 || status === 404 || status === 410;
            return { problem: gone ? "gone" : "failed" };
        }
    }

    async function ready(uri: string): Promise<FileState> {
        const kind = fileKind(await folder.head(uri, HEAD_BYTES), uri);
        return { status: "ready", file: { ...kind, uri } };
    }

    async function run(job: Job): Promise<FileState> {
        if (added >= TRIM_EACH) {
            added = 0;
            folder.trim(MOST_KEPT);
        }
        let [key, wholeKey] = await Promise.all([keyOf(job.url), job.whole && keyOf(job.whole)]);
        if (stopped || job.again) return { status: "failed", problem: "failed" };
        const kept = folder.find(key) ?? (wholeKey ? folder.find(wholeKey) : null);
        if (kept) return ready(kept);
        let part = folder.begin(key);
        const { problem, variant } = await fetchInto(job, part);
        if (problem) {
            folder.remove(key);
            return { status: "failed", problem };
        }
        const head = await folder.head(part, HEAD_BYTES);
        // A sign-out, or the folder was emptied: nothing more is written.
        if (stopped || job.again) return { status: "failed", problem: "failed" };
        // Asked for a copy and sent the picture itself: it is kept as that, unless that is on its
        // way or here already, so it is not fetched a second time to be opened.
        const sentWhole =
            !!wholeKey &&
            variant !== `w${SMALL}` &&
            !jobs.has(job.whole!) &&
            !folder.find(wholeKey);
        if (sentWhole) {
            const to = folder.begin(wholeKey);
            folder.copy(part, to);
            folder.remove(key);
            [key, part] = [wholeKey, to];
        }
        const uri = folder.finish(key, fileKind(head, job.name, job.url.split("?")[0]!).fileName);
        added += folder.size(uri);
        const state = await ready(uri);
        if (sentWhole && !stopped && !job.again) set(job.whole!, state);
        return state;
    }

    function next() {
        // What the person asked for goes before what loads by itself, and that before what is
        // fetched ahead.
        const waiting = [...jobs.values()].filter((job) => !job.started);
        const rank = (job: Job) => (job.spare ? 2 : job.byItself ? 1 : 0);
        waiting.sort((a, b) => rank(a) - rank(b));
        for (const job of waiting) {
            if (stopped || running >= AT_ONCE) return;
            // A job that ended at once may have started it already.
            if (job.started) continue;
            job.started = true;
            running += 1;
            void run(job)
                .catch((error: unknown): FileState => {
                    onError(error);
                    return { status: "failed", problem: "failed" };
                })
                .then((state) => {
                    running -= 1;
                    const again = job.again || (job.retry && state.status === "failed");
                    if (again && !stopped) {
                        job.again = job.retry = job.started = false;
                        return next();
                    }
                    jobs.delete(job.url);
                    job.problem = state.status === "failed" ? state.problem : undefined;
                    // Nobody asked: a screen that shows it later asks for it then.
                    set(job.url, job.spare && state.status === "failed" ? NONE : state);
                    job.end(state.status === "ready" ? state.file : null);
                    next();
                });
        }
    }

    function load(
        address: string,
        name: string,
        byItself: boolean,
        small: boolean,
        spare: boolean
    ): Promise<OpenedFile | null> {
        const at = place(address, small);
        if (!at || stopped) return Promise.resolve(null);
        const { url, whole, own } = at;
        const state = stateOf(at);
        if (state.status === "ready" && folder.has(state.file.uri)) {
            return Promise.resolve(state.file);
        }
        const current = jobs.get(url);
        if (current) {
            if (!byItself && !current.started) current.byItself = false;
            if (!spare && current.spare) {
                current.spare = false;
                current.retry = current.started;
                set(url, { status: "loading", done: null });
            }
            return current.done;
        }
        let end: Job["end"] = () => {};
        const done = new Promise<OpenedFile | null>((resolve) => {
            end = resolve;
        });
        jobs.set(url, { url, whole, own, name, byItself, spare, started: false, done, end });
        // What is fetched ahead is not said to be loading: a screen that shows it then asks for
        // it, and it goes on as that screen's.
        if (!spare) set(url, { status: "loading", done: null });
        next();
        return done;
    }

    return {
        /** Null for one that the app does not fetch. */
        source: (address: string) => sourceOf(address, base),

        /** `small` for a picture that is drawn small, as in a chat. */
        state(address: string, small = false): FileState {
            const at = place(address, small);
            return at ? stateOf(at) : NONE;
        },

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /**
         * `byItself` when nobody asked for it: large ones are left alone. `small` when it is only
         * drawn small: opening, sharing and saving take the whole file.
         */
        load: (address: string, name: string, byItself = false, small = false) =>
            load(address, name, byItself, small, false),

        /**
         * A picture of a chat before the chat is opened, as it is drawn there. Only one of our
         * own server: no other site hears of a picture that nobody looked at. False when it was
         * to be fetched and did not come.
         */
        async ahead(address: string): Promise<boolean> {
            const at = place(address, true);
            if (!at?.own) return true;
            const done = load(address, "", true, true, true);
            const job = jobs.get(at.url);
            // One that is gone or too large says nothing about the next one.
            return (
                (await done) !== null || job?.problem === "gone" || job?.problem === "too-large"
            );
        },

        /** One that this device just sent: it is here already. */
        async keep(address: string, name: string, from: string) {
            const url = sourceOf(address, base)?.url;
            if (!url || stopped || jobs.has(url)) return;
            const key = await keyOf(url);
            if (stopped || folder.find(key)) return;
            const part = folder.begin(key);
            folder.copy(from, part);
            const kind = fileKind(await folder.head(part, HEAD_BYTES), name);
            if (stopped) return;
            const uri = folder.finish(key, kind.fileName);
            set(url, { status: "ready", file: { ...kind, uri } });
        },

        /** It moved out of sight. What did not start yet is left alone. */
        leave(address: string, small = false) {
            const url = place(address, small)?.url;
            const job = url ? jobs.get(url) : undefined;
            if (!url || !job || job.started || !job.byItself || job.spare) return;
            jobs.delete(url);
            set(url, NONE);
            job.end(null);
        },

        /** Forgets one that the system deleted, so it is fetched again. False when it is there. */
        lost(address: string, small = false): boolean {
            const at = place(address, small);
            const state = at ? stateOf(at) : NONE;
            if (!at || state.status !== "ready" || folder.has(state.file.uri)) return false;
            // What was drawn may be the copy or the picture itself.
            for (const url of [at.url, at.whole]) {
                const its = url ? states.get(url) : undefined;
                if (its?.status === "ready" && !folder.has(its.file.uri)) set(url!, NONE);
            }
            return true;
        },

        /**
         * What had these is gone from this device: so are they. One that is on its way is left,
         * as a screen is waiting for it.
         */
        async drop(addresses: string[]) {
            for (const address of addresses) {
                for (const small of [false, true]) {
                    const at = place(address, small);
                    if (!at || jobs.has(at.url)) continue;
                    const key = await keyOf(at.url);
                    if (stopped) return;
                    folder.remove(key);
                    states.delete(at.url);
                }
            }
            listeners.forEach((listener) => listener());
        },

        /** There is a connection again: what failed without one can be loaded. */
        onConnected: () =>
            forget((state) => state.status === "failed" && state.problem === "offline"),

        /** What is kept may no longer be. It is fetched again if needed. */
        clear() {
            folder.clear();
            for (const job of jobs.values()) if (job.started) job.again = true;
            transfers.forEach((transfer) => transfer.cancel());
            forget((state) => state.status === "ready");
        },

        /** At sign-out. When it is done, nothing writes to the folder any more. */
        async stop() {
            stopped = true;
            const ending = [...transfers].map((transfer) => transfer.answer);
            transfers.forEach((transfer) => transfer.cancel());
            for (const job of jobs.values()) if (!job.started) job.end(null);
            await Promise.allSettled(ending);
        },
    };
}
