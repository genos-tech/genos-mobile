/**
 * A copy of a note on the device, to read at once while the editor of the web app loads, and
 * without a network. It is never written back: editing is the editor's alone, so an old copy can
 * not be saved over a newer note.
 */
import { type Api, ApiError } from "./api";
import { readBody } from "./body";
import type { NoteKind } from "./links";
import { keyOf, type NoteLists, type NoteRow } from "./notes";

export interface NoteCopy {
    /** "" for a note without a title. */
    title: string;
    /** The blocks. Of a page (HTML) note the server keeps its words here, not the page. */
    body: unknown[];
    html: boolean;
    /** When the note was last changed. */
    at: number;
}

export interface NoteCopyStore {
    taskPage(key: string): Promise<{ at: number; value: unknown } | null>;
    putTaskPage(
        key: string,
        at: number,
        value: unknown,
        most?: { like: string; count: number }
    ): Promise<void>;
    removeTaskPage(key: string): Promise<void>;
    /**
     * Removes the pages kept before `before` whose key starts so and is not one of these, and
     * says what was in them.
     */
    dropPagesNamed(prefix: string, keys: string[], before: number): Promise<unknown[]>;
}

const PREFIX = "note:";
/** The projects the person was in when the last list of them came. */
const PROJECTS = "note-projects";
const NO_REFS = { note: "", chat: "", project: "" };
/** Copies that stay on the device. */
export const KEEP_NOTES = 100;
/** As many as are fetched before they are opened. */
export const MOST_NOTES = 30;
/** A longer one is read in the editor only: the device's database has a limit. */
const MOST_CHARS = 300_000;
/** After this many in a row that did not come, the rest wait for the next connection. */
const MOST_MISSES = 3;

const PATHS: Record<NoteKind, string> = { personal: "personal", task: "task", chat: "chat" };

export const noteCopyKey = (kind: NoteKind, id: string) => `${PREFIX}${kind}:${id}`;

/** What stays of a copy that is old: the pictures it had, to go when the note goes. */
type Emptied = { at: number; pictures: string[] };

const picturesOf = (kept: unknown): string[] => {
    const { body, pictures = [] } = (kept ?? {}) as Partial<NoteCopy & Emptied>;
    return [
        ...pictures,
        ...readBody(body, NO_REFS).flatMap((block) =>
            block.kind === "media" && block.url ? [block.url] : []
        ),
    ];
};

/** genos-api itself said no, not something between the app and it. */
const isGone = (error: unknown): boolean =>
    error instanceof ApiError &&
    error.fromApi &&
    (error.kind === "not-found" || error.kind === "forbidden");

export async function loadNoteCopy(
    api: Api,
    teamId: string,
    userId: string,
    kind: NoteKind,
    id: string
): Promise<NoteCopy> {
    const note = await api.get<Record<string, unknown> | null>(
        `/api/v2/note/${PATHS[kind]}/single/`,
        { team_id: teamId, user_id: userId, note_id: id }
    );
    if (!note || !Array.isArray(note.body)) throw new Error("not a note");
    return {
        title: typeof note.title === "string" ? note.title.trim() : "",
        body: note.body,
        html: note.bodyFormat === "html",
        at: Date.parse(String(note.tsUpdated)) || 0,
    };
}

export type NoteCopies = ReturnType<typeof createNoteCopies>;

export function createNoteCopies({
    store,
    load,
    drop = async () => {},
    now = Date.now,
    onError = () => {},
}: {
    store: NoteCopyStore;
    /** Null in a build with no servers. */
    load: ((kind: NoteKind, id: string) => Promise<NoteCopy>) | null;
    /** Takes the pictures of notes that left the device from it too. */
    drop?: (addresses: string[]) => Promise<void>;
    now?: () => number;
    onError?: (error: unknown) => void;
}) {
    let stopped = false;
    const running = new Map<string, Promise<Refreshed>>();
    const following = new Map<string, Promise<Refreshed>>();

    type Refreshed = "kept" | "held" | "gone" | "offline" | "failed";

    /** The notes the person is writing in, whose copy would be old the moment it was stored. */
    const writing = new Set<string>();
    /** How often each was written in, and each kind lost: an answer from before is not stored. */
    const changed = new Map<string, number>();
    const change = (mark: string) => changed.set(mark, (changed.get(mark) ?? 0) + 1);
    const state = (kind: NoteKind, key: string) => `${changed.get(key)}/${changed.get(kind)}`;

    async function pictures(removed: unknown[]) {
        const addresses = removed.flatMap(picturesOf);
        if (addresses.length) await drop(addresses).catch(onError);
    }

    async function fetch(kind: NoteKind, id: string): Promise<Refreshed> {
        const key = noteCopyKey(kind, id);
        if (!load || stopped) return "failed";
        const before = state(kind, key);
        try {
            const copy = await load(kind, id);
            // A sign-out while it was on its way.
            if (stopped) return "failed";
            if (writing.has(key) || state(kind, key) !== before) return "held";
            const long = JSON.stringify(copy.body).length > MOST_CHARS;
            // Of a very long one only when it was changed, so that it is not fetched every time.
            const kept = long ? { at: copy.at } : copy;
            await store.putTaskPage(key, now(), kept, { like: PREFIX, count: KEEP_NOTES });
            return "kept";
        } catch (error) {
            if (stopped) return "failed";
            // Deleted, or this person may no longer read it.
            if (isGone(error)) {
                const kept = await store.taskPage(key).catch(() => null);
                await store.removeTaskPage(key).catch(onError);
                await pictures([kept?.value]);
                return "gone";
            }
            onError(error);
            return error instanceof ApiError && error.kind === "offline" ? "offline" : "failed";
        }
    }

    /**
     * Never rejects. One that is under way may have been asked before the last edit, so one more
     * follows it, for everybody who asks meanwhile.
     */
    const refresh = (kind: NoteKind, id: string): Promise<Refreshed> => {
        const key = noteCopyKey(kind, id);
        const under = running.get(key);
        if (!under) {
            const run = fetch(kind, id)
                .catch((error: unknown): Refreshed => {
                    onError(error);
                    return "failed";
                })
                .finally(() => running.delete(key));
            running.set(key, run);
            return run;
        }
        let next = following.get(key);
        if (!next) {
            next = under.then(() => {
                following.delete(key);
                return refresh(kind, id);
            });
            following.set(key, next);
        }
        return next;
    };

    /** What is kept of a note: the copy, or only when a very long one was changed. */
    const entry = async (kind: NoteKind, id: string): Promise<Partial<NoteCopy> | null> => {
        const kept = await store.taskPage(noteCopyKey(kind, id));
        return kept ? (kept.value as Partial<NoteCopy>) : null;
    };
    const read = async (kind: NoteKind, id: string): Promise<NoteCopy | null> => {
        const kept = await entry(kind, id);
        return kept?.body ? (kept as NoteCopy) : null;
    };

    /** Every copy of a note of this kind goes. Those still to be read are fetched again. */
    async function lost(kind: NoteKind) {
        change(kind);
        await pictures(
            await store.dropPagesNamed(`${PREFIX}${kind}:`, [], Number.MAX_SAFE_INTEGER)
        );
    }

    return {
        read,
        refresh,
        lost,

        /** The copy, or for a note that is being written in what the server has now. */
        async current(kind: NoteKind, id: string): Promise<NoteCopy | null> {
            if (!writing.has(noteCopyKey(kind, id))) return read(kind, id);
            const copy = await load?.(kind, id).catch(() => null);
            return copy && !stopped ? copy : null;
        },

        /** The person wrote in it: the copy is old, and none is stored until they leave it. */
        async edited(kind: NoteKind, id: string) {
            const key = noteCopyKey(kind, id);
            writing.add(key);
            change(key);
            const kept = await store.taskPage(key);
            const pictures = picturesOf(kept?.value);
            // Changed long ago, so that it is fetched again.
            if (pictures.length) await store.putTaskPage(key, now(), { at: 0, pictures });
            else await store.removeTaskPage(key);
        },

        left(kind: NoteKind, id: string) {
            writing.delete(noteCopyKey(kind, id));
        },

        /**
         * Of the projects the person is in now. When one of the last list is not among them, the
         * notes of tasks go: a copy does not say which project it is of.
         */
        async ofProjects(ids: number[]) {
            const before = (await store.taskPage(PROJECTS))?.value;
            if (Array.isArray(before) && before.some((id) => !ids.includes(id as number))) {
                await lost("task");
            }
            await store.putTaskPage(PROJECTS, now(), ids);
        },

        /**
         * The notes the person opened last, then those changed last, so that they are here before
         * they are opened. What the lists no longer have leaves the device; a copy made after
         * the lists were asked for (`asOf`) stays, as they cannot know it. Says which pictures
         * the notes have that are wanted here.
         */
        async ahead({ notes, recent }: NoteLists, asOf: number): Promise<string[]> {
            const listed = new Map(notes.map((note) => [keyOf(note), note]));
            const wanted = new Map<string, NoteRow>();
            const latest = [...notes].sort((a, b) => b.at - a.at);
            for (const note of [...recent, ...latest]) {
                if (wanted.size >= MOST_NOTES) break;
                wanted.set(keyOf(note), note);
            }
            await pictures(
                await store.dropPagesNamed(
                    PREFIX,
                    [...notes, ...recent].map(({ kind, id }) => noteCopyKey(kind, id)),
                    asOf
                )
            );
            let misses = 0;
            for (const [key, { kind, id }] of wanted) {
                if (stopped || misses >= MOST_MISSES) break;
                const kept = await entry(kind, id);
                // The list says when it was changed; a copy that is not older is left.
                if (kept && (kept.at ?? 0) >= (listed.get(key)?.at ?? 0)) continue;
                const answer = await refresh(kind, id);
                misses = answer === "failed" || answer === "offline" ? misses + 1 : 0;
            }
            const images: string[] = [];
            for (const { kind, id } of wanted.values()) {
                if (stopped) return [];
                const { body } = (await entry(kind, id)) ?? {};
                images.push(
                    ...readBody(body, NO_REFS).flatMap((block) =>
                        block.kind === "media" && block.media === "image" ? [block.url] : []
                    )
                );
            }
            return images;
        },

        stop() {
            stopped = true;
        },
    };
}
