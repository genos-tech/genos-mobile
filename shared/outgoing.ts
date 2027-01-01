/**
 * Pictures and files on their way to the server: chosen for a message, then part of a message that
 * waits to be sent. Each is a copy of our own until its message is on the server.
 */
import { noRoomIn } from "./no-room";
import { type Refusal, refusalFrom } from "./refusal";
import { fileKind, HEAD_BYTES } from "./file-kind";
import type { OpenedFile } from "./files";
import type { Attachment, SendProblem, Unsent } from "./messages";

/** What was picked on the device, ready to be sent as it is. */
export interface Picked {
    /** A file that may be moved away. */
    uri: string;
    name: string;
    /** As the system says. It decides only which block the message gets, as in the web app. */
    mime: string;
    width?: number;
    height?: number;
}

export interface Upload {
    /** Status 0 when there was no answer. */
    answer: Promise<{ status: number; problem: string; body: string }>;
    cancel(): void;
}

/** The platform's way of sending a file as a form. It must refuse to follow a redirect. */
export type Uploader = (options: {
    url: string;
    headers: Record<string, string>;
    from: string;
    name: string;
    mime: string;
    /** What the server calls the file's field, and the other fields it asks for. */
    field?: string;
    fields?: Record<string, string>;
    onProgress: (done: number) => void;
}) => Upload;

/** A folder with one file for each id. */
export interface OutgoingFolder {
    /** Moves the file in. */
    add(id: string, from: string): void;
    rename(id: string, fileName: string): void;
    uri(id: string): string | null;
    size(id: string): number;
    head(id: string, length: number): Promise<Uint8Array>;
    ids(): string[];
    remove(id: string): void;
}

export type Uploaded =
    | { url: string }
    /** `offline` and `server` pass; the others do not change by trying again. */
    | {
          problem: "offline" | "server" | "cancelled" | SendProblem;
          /** The content filter did not take the file. */
          refusal?: Refusal;
      };

export interface OutgoingOptions {
    base: string | null;
    token: (options?: { refused?: string }) => Promise<string | null>;
    upload: Uploader;
    folder: OutgoingFolder;
    store: {
        mark(key: string): Promise<string | null>;
        setMark(key: string, value: string): Promise<void>;
        unsent(): Promise<Unsent[]>;
    };
    newId: () => string;
    /** The ids of files that something else than a message still needs. */
    held?: () => Promise<string[]>;
    /** The largest file in MB that this person's plan takes, or null when the server did not say. */
    limitMb: () => Promise<number | null>;
    /** It is on the server under this address, and still here. */
    onUploaded?: (url: string, uri: string, name: string) => void;
    onError?: (error: unknown) => void;
}

const MB = 1024 * 1024;
/** What the server takes from nobody, whatever the plan. */
export const MOST_MB = 95;
/** For one message. */
export const MOST_FILES = 10;
const CHOSEN = "outgoing.chosen";
/** Stands in a waiting message where the address will be. */
const HERE = "outgoing:";

type Chosen = Record<string, Attachment[]>;
const NOTHING: Attachment[] = [];

const isPicture = (file: Attachment) => file.mime.startsWith("image/");

/** The blocks the web app writes for the files of a message, after its text. */
export const withFiles = (body: unknown[], files: Attachment[] = []): unknown[] => [
    ...body,
    ...files.map((file) => ({
        type: isPicture(file) ? "image" : "file",
        props: { url: file.url ?? HERE + file.id, name: file.name },
        children: [],
    })),
];

/** The same with every file still here, for the screen: one that is sent need not be fetched. */
export const withFilesHere = (body: unknown[], files: Attachment[] = []): unknown[] =>
    withFiles(
        body,
        files.map(({ url, ...file }) => (file.linked ? { ...file, url } : file))
    );

export type Outgoing = ReturnType<typeof createOutgoing>;

export function createOutgoing(options: OutgoingOptions) {
    const { base, token, upload, folder, store, newId, limitMb } = options;
    const { onUploaded = () => {}, onError = () => {}, held = async () => [] } = options;
    let chosen: Chosen = {};
    /** In the folder, and not yet in any message or field. */
    const arriving = new Set<string>();
    /** What is known of each file here, for the screen. */
    const here = new Map<string, Attachment>();
    /** Opened from a waiting message: another app may still read it, until the next start. */
    const lent = new Set<string>();
    /** How many are being made ready for a field. */
    const coming = new Map<string, number>();
    const progress = new Map<string, number>();
    const transfers = new Map<string, Upload>();
    const listeners = new Set<() => void>();
    let known: number | null = null;
    let stopped = false;

    const tell = () => listeners.forEach((listener) => listener());

    async function choose(key: string, files: Attachment[]) {
        const { [key]: _, ...others } = chosen;
        chosen = files.length ? { ...others, [key]: files } : others;
        tell();
        await store.setMark(CHOSEN, JSON.stringify(chosen));
    }

    /** Deletes what no field and no waiting message has any more. */
    async function tidy() {
        // First the fields: a file goes from there into a message, never back.
        const used = new Set([
            ...arriving,
            ...lent,
            ...Object.values(chosen)
                .flat()
                .map(({ id }) => id),
        ]);
        for (const { attachments = [] } of await store.unsent()) {
            attachments.forEach(({ id }) => used.add(id));
        }
        (await held()).forEach((id) => used.add(id));
        if (stopped) return;
        for (const id of folder.ids()) {
            if (used.has(id) || arriving.has(id)) continue;
            transfers.get(id)?.cancel();
            here.delete(id);
            folder.remove(id);
        }
    }

    async function askLimit(again = false): Promise<number> {
        if (known === null || again) known = (await limitMb().catch(() => null)) ?? known;
        return Math.min(known ?? MOST_MB, MOST_MB);
    }

    async function send(file: Attachment, channelId: string): Promise<Uploaded> {
        const from = folder.uri(file.id);
        if (!from) return { problem: { kind: "missing" } };
        let access = await token();
        for (let attempt = 0; ; attempt += 1) {
            if (!base || !access) return { problem: "offline" };
            if (stopped) return { problem: "cancelled" };
            const transfer = upload({
                url: `${base}/api/v3/channels/${encodeURIComponent(channelId)}/uploads/`,
                headers: { Accept: "application/json", Authorization: `Bearer ${access}` },
                from,
                name: file.name,
                mime: file.mime,
                onProgress: (done) => {
                    progress.set(file.id, done);
                    tell();
                },
            });
            transfers.set(file.id, transfer);
            const { status, problem, body } = await transfer.answer.finally(() => {
                transfers.delete(file.id);
                progress.delete(file.id);
                tell();
            });
            if (problem === "cancelled") return { problem: "cancelled" };
            if (problem === "network") return { problem: "offline" };
            if (problem === "missing") return { problem: { kind: "missing" } };
            if (problem) return { problem: "server" };
            if (status === 401 && attempt === 0) {
                access = await token({ refused: access });
                continue;
            }
            return answerOf(status, body);
        }
    }

    function answerOf(status: number, body: string): Uploaded {
        let said: Record<string, unknown> = {};
        try {
            said = (JSON.parse(body) ?? {}) as Record<string, unknown>;
        } catch {
            // Not from genos-api.
        }
        if (status >= 200 && status < 300) {
            const { url } = said;
            return typeof url === "string" && /^https?:\/\//.test(url)
                ? { url }
                : { problem: "server" };
        }
        const why = noRoomIn(status, said);
        if (why) return { problem: { kind: "no-room", why } };
        if (status === 413) {
            const limit = typeof said.limit_mb === "number" ? said.limit_mb : null;
            known = limit ?? known;
            return { problem: { kind: "too-large", limitMb: limit } };
        }
        const filtered = status === 422 ? refusalFrom(said) : null;
        if (filtered?.kind === "cropped") {
            return { problem: { kind: "cropped" }, refusal: filtered };
        }
        // Without the API's own words, something in between may have answered.
        const passes = status < 400 || status >= 500 || [401, 408, 429].includes(status);
        const refused = !passes && ("error" in said || "detail" in said);
        return {
            problem: refused ? { kind: "refused" } : "server",
            ...(filtered && { refusal: filtered }),
        };
    }

    /** The file of a waiting message, by the address its block has. */
    function shown(address: string): OpenedFile | null {
        const file = address.startsWith(HERE) ? here.get(address.slice(HERE.length)) : null;
        const uri = file && folder.uri(file.id);
        if (!uri) return null;
        const { picture, viewable, width, height } = file;
        const size = width && height ? { size: { width, height } } : {};
        return { uri, fileName: file.name, picture, viewable, ...size };
    }

    return {
        async open() {
            try {
                chosen = (JSON.parse((await store.mark(CHOSEN)) ?? "{}") ?? {}) as Chosen;
            } catch (error) {
                onError(error);
            }
            // The app was closed right after a message was written: it is in there already.
            const waiting = (await store.unsent()).flatMap(({ attachments = [] }) => attachments);
            const sent = new Set(waiting.map(({ id }) => id));
            const left = Object.entries(chosen).map(([key, files]): [string, Attachment[]] => [
                key,
                files.filter(({ id, linked }) => !sent.has(id) && (linked || folder.uri(id))),
            ]);
            chosen = Object.fromEntries(left.filter(([, files]) => files.length));
            [...waiting, ...Object.values(chosen).flat()].forEach((file) =>
                here.set(file.id, file)
            );
            await tidy();
        },

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        chosen: (key: string): Attachment[] => chosen[key] ?? NOTHING,

        /** The largest file that is taken now, in MB. */
        limit: () => askLimit(),

        /** How many more will come to this field: its message waits for them. */
        coming: (key: string): number => coming.get(key) ?? 0,

        /** Some are being made ready. To be called back for each one that is done, or was not. */
        expect(key: string, count: number): () => void {
            const change = (by: number) => {
                coming.set(key, (coming.get(key) ?? 0) + by);
                tell();
            };
            change(count);
            return () => change(-1);
        },

        /**
         * Adds files to what is chosen for a message, and says which are larger than the server
         * takes, or do not fit into one message.
         */
        async add(key: string, picked: Picked[]) {
            let limit = await askLimit();
            let sure = false;
            const tooLarge: string[] = [];
            let tooMany = false;
            for (const { uri, name, mime, width, height } of picked) {
                if (stopped) break;
                if ((chosen[key]?.length ?? 0) >= MOST_FILES) {
                    tooMany = true;
                    break;
                }
                const id = newId();
                arriving.add(id);
                try {
                    folder.add(id, uri);
                    const size = folder.size(id);
                    if (size > limit * MB && !sure) {
                        // The plan may have changed since it was asked.
                        limit = await askLimit(true);
                        sure = true;
                    }
                    if (size > limit * MB) {
                        tooLarge.push(name);
                        folder.remove(id);
                        continue;
                    }
                    const kind = fileKind(await folder.head(id, HEAD_BYTES), name);
                    folder.rename(id, kind.fileName);
                    const { picture, viewable } = kind;
                    const file: Attachment = { id, name, mime, size, picture, viewable };
                    if (width && height) Object.assign(file, { width, height });
                    here.set(id, file);
                    await choose(key, [...(chosen[key] ?? []), file]);
                } finally {
                    arriving.delete(id);
                }
            }
            return { tooLarge, tooMany, limit };
        },

        /**
         * Chooses a picture that is on a server already, such as a GIF: nothing of it is uploaded.
         * False when the message is full.
         */
        async link(
            key: string,
            gif: { name: string; url: string; preview: string; width?: number; height?: number }
        ): Promise<boolean> {
            if (stopped || (chosen[key]?.length ?? 0) >= MOST_FILES) return false;
            const { name, url, preview, width, height } = gif;
            const file: Attachment = {
                ...{ id: newId(), name, mime: "image/gif", size: 0, url, linked: { preview } },
                ...{ picture: true, viewable: true },
                ...(width && height && { width, height }),
            };
            here.set(file.id, file);
            await choose(key, [...(chosen[key] ?? []), file]);
            return true;
        },

        async remove(key: string, id: string) {
            await choose(
                key,
                (chosen[key] ?? []).filter((file) => file.id !== id)
            );
            await tidy();
        },

        /**
         * Takes what is chosen out of the field, for a message that is about to be written. It
         * stays chosen on the device until that is done: `kept`, or `putBack` when it failed.
         */
        take(key: string) {
            const files = chosen[key] ?? NOTHING;
            files.forEach(({ id }) => arriving.add(id));
            const settled = () => files.forEach(({ id }) => arriving.delete(id));
            const { [key]: _, ...others } = chosen;
            chosen = others;
            if (files.length) tell();
            return {
                files,
                async kept() {
                    if (files.length) await store.setMark(CHOSEN, JSON.stringify(chosen));
                    settled();
                },
                async putBack() {
                    if (files.length) await choose(key, [...files, ...(chosen[key] ?? [])]);
                    settled();
                },
            };
        },

        here: shown,

        /** The same to hand it on: then it stays, also when its message is sent meanwhile. */
        lend(address: string): OpenedFile | null {
            const file = shown(address);
            if (file) lent.add(address.slice(HERE.length));
            return file;
        },

        /** Where a chosen file is, for its small picture in the field. */
        uri: (id: string): string | null => folder.uri(id),

        /** From 0 to 1 for a waiting message, or null while nothing of it is being sent. */
        progress(files: Attachment[]): number | null {
            if (!files.some(({ id }) => progress.has(id))) return null;
            const total = files.reduce((sum, { size }) => sum + size, 0);
            const done = files.reduce(
                (sum, { id, url, size }) => sum + size * (url ? 1 : (progress.get(id) ?? 0)),
                0
            );
            return total ? done / total : 0;
        },

        async upload(file: Attachment, channelId: string): Promise<Uploaded> {
            const result = await send(file, channelId);
            const uri = folder.uri(file.id);
            if ("problem" in result || stopped) return result;
            // Written behind the address by the web app too: the place is known before the picture.
            const url =
                isPicture(file) && file.width && file.height
                    ? `${result.url}#size=${file.width}x${file.height}`
                    : result.url;
            if (uri) onUploaded(url, uri, file.name);
            return { url };
        },

        tidy: () => tidy().catch(onError),

        /** At sign-out. */
        async stop() {
            stopped = true;
            const ending = [...transfers.values()].map((transfer) => transfer.answer);
            transfers.forEach((transfer) => transfer.cancel());
            await Promise.allSettled(ending);
        },
    };
}
