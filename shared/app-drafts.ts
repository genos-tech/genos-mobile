/**
 * The drafts that a connected AI app left for this person, one for a chat and one for a thread.
 * An app only ever leaves one: it is sent when the person has put it in the field and pressed Send
 * there. Nothing in this file sends anything.
 *
 * A draft stays on the server until it is discarded or a message was sent from it. Which one is in
 * the field is known on this device, which also keeps what was typed. While the server does not
 * offer drafts, nothing of them shows and they are not asked for.
 */
import { type Api, ApiError } from "./api";
import { type Block, type Inline, readBody, type RefWords } from "./body";
import { editable } from "./compose";
import type { StoreChange, Unsent } from "./messages";
import { blocksToHtml, htmlToBlocks, RICH, sameBody } from "./rich";
import { appFamily, type ViaApp } from "./via-app";

// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

export interface AppDraft {
    id: string;
    chat: string;
    /** Where it goes: the chat, or the message a thread is about. As what is typed there. */
    field: string;
    body: unknown[];
    /** Null for an app that has no mark here. */
    app: ViaApp | null;
    at: number;
    expiresAt: number;
}

export interface FieldDraft {
    draft: AppDraft;
    /** "used": its words were put in the field. "discarded": it can still be taken back. */
    state: "waiting" | "used" | "discarded";
}

export type AppDraftsState = ReadonlyMap<string, FieldDraft>;

export interface AppDraftStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
    unsent(): Promise<Unsent[]>;
    onChange(listener: (change: StoreChange) => void): () => void;
}

const KEY = "chat.app_drafts";
const PATH = "/api/v3/chat/drafts/";

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** One row of `GET /api/v3/chat/drafts/`. */
function draftOf(row: unknown): AppDraft[] {
    const { id, channel_id, thread_root_id, body, app, updated_at, expires_at } = (row ??
        {}) as Record<string, unknown>;
    const field = text(thread_root_id) || text(channel_id);
    if (!text(id) || !field || !Array.isArray(body) || !body.length) return [];
    return [
        {
            id: text(id),
            chat: text(channel_id),
            field,
            body,
            app: appFamily(app) ?? null,
            at: Date.parse(text(updated_at)) || 0,
            expiresAt: Date.parse(text(expires_at)) || Infinity,
        },
    ];
}

export function createAppDrafts({
    store,
    api,
    isHere,
    undoMs = () => 5_000,
    now = Date.now,
    onError = () => {},
}: {
    store: AppDraftStore;
    /** Null in a build with no servers. */
    api: Api | null;
    /** Whether a chat is one of the open team's. The server answers for all of them at once. */
    isHere: (chat: string) => boolean;
    /** How long a discarded one can be taken back. Only then the server is told. */
    undoMs?: () => number;
    now?: () => number;
    onError?: (error: unknown) => void;
}) {
    let on = false;
    let all: AppDraft[] = [];
    /** The id of the draft whose words are in a field, by field. */
    let used: Record<string, string> = {};
    /** Taken out of a field to be sent, and not yet kept as a message. */
    const leaving = new Set<string>();
    /** In a message that waits on the device. */
    let waiting = new Set<string>();
    /** Discarded, with the end of the time to take it back. */
    const discarding = new Map<string, number>();
    /** Erased from here: a list asked for before that must not bring them back. */
    const erased = new Set<string>();
    let state: AppDraftsState = new Map();
    const listeners = new Set<() => void>();
    /** Goes up when a list that is on its way would be from before what happened here. */
    let changes = 0;
    let running: Promise<void> | null = null;
    let again = false;
    let stopped = false;

    function publish() {
        if (stopped) return;
        const next = new Map<string, FieldDraft>();
        for (const draft of on ? all : []) {
            const { id, field } = draft;
            if (leaving.has(id) || waiting.has(id) || draft.expiresAt <= now()) continue;
            const is = discarding.has(id) ? "discarded" : used[field] === id ? "used" : "waiting";
            const before = state.get(field);
            // The same one stays the same, so its row is not drawn again.
            next.set(
                field,
                before?.draft === draft && before.state === is ? before : { draft, state: is }
            );
        }
        state = next;
        listeners.forEach((listener) => listener());
    }

    function keep() {
        if (stopped) return;
        // This is the open team's own data: nothing of another team is written into it. One in a
        // field is of this team, also while the list of its chats is not there yet.
        const drafts = all.filter(({ id, chat, field }) => used[field] === id || isHere(chat));
        const value = on ? { drafts, used } : null;
        void store.setMark(KEY, JSON.stringify(value)).catch(onError);
    }

    function drop(ids: ReadonlySet<string>) {
        changes += 1;
        all = all.filter(({ id }) => !ids.has(id));
        used = Object.fromEntries(Object.entries(used).filter(([, id]) => !ids.has(id)));
    }

    async function read(from: Api, whether: boolean) {
        let ask = whether;
        do {
            again = false;
            if (ask) {
                const config = await from.get<Record<string, unknown> | null>(
                    "/api/v2/runtime-config/"
                );
                if (stopped) return;
                ask = false;
                on = config?.chat_drafts === true;
            }
            if (!on) {
                all = [];
                used = {};
                publish();
                return keep();
            }
            const before = changes;
            const answer = await from.get<{ drafts?: unknown }>(PATH);
            if (stopped) return;
            if (!Array.isArray(answer?.drafts)) throw new Error("not a list of drafts");
            if (before !== changes) {
                again = true;
                continue;
            }
            // An earlier version of the app did not keep the chat.
            const old = new Map(all.flatMap((draft) => (draft.chat ? [[draft.id, draft]] : [])));
            all = answer.drafts
                .flatMap(draftOf)
                .filter(({ id }) => !erased.has(id))
                // A draft is never changed: another one has another id.
                .map((draft) => old.get(draft.id) ?? draft);
            const known = new Set(all.map(({ id }) => id));
            used = Object.fromEntries(Object.entries(used).filter(([, id]) => known.has(id)));
            publish();
            keep();
        } while (again);
    }

    /** `whether`: also asks if the server offers drafts at all. */
    function refresh(whether = false): Promise<void> {
        if (!api || stopped || (!on && !whether)) return Promise.resolve();
        if (running) {
            again = true;
            return running;
        }
        // Quiet: the next time a field opens, it is asked again.
        running = read(api, whether)
            .catch(onError)
            .finally(() => {
                running = null;
            });
        return running;
    }

    /** What waits to be sent. A draft that was in it is either sent by now or free again. */
    async function readUnsent(): Promise<void> {
        const messages = await store.unsent();
        const next = new Set(messages.flatMap(({ draftId }) => draftId ?? []));
        const gone = new Set([...waiting].filter((id) => !next.has(id)));
        waiting = next;
        if (!gone.size) return publish();
        // Only the server knows which: until it has said, it is not offered a second time.
        drop(gone);
        publish();
        keep();
        void refresh();
    }

    const stopHearing = store.onChange(({ kind }) => {
        if (waiting.size && (kind === "unsent" || kind === "confirmed")) {
            void readUnsent().catch(onError);
        }
    });

    async function erase(draft: AppDraft) {
        discarding.delete(draft.id);
        erased.add(draft.id);
        drop(new Set([draft.id]));
        publish();
        keep();
        try {
            if (!api) throw new ApiError("offline");
            await api.delete(`${PATH}${encodeURIComponent(draft.id)}/`);
        } catch (error) {
            if (error instanceof ApiError && error.kind === "not-found") return;
            onError(error);
            // It is still there, and is shown again.
            erased.delete(draft.id);
            all = [draft, ...all];
            publish();
            keep();
        }
    }

    const at = (field: string, is: FieldDraft["state"]) => {
        const found = state.get(field);
        return found?.state === is ? found.draft : undefined;
    };

    return {
        get: () => state,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** What is on the device. */
        async open() {
            try {
                const kept = JSON.parse((await store.mark(KEY)) ?? "null") as {
                    drafts?: AppDraft[];
                    used?: Record<string, string>;
                } | null;
                if (!kept) return;
                on = true;
                all = (kept.drafts ?? []).map((draft) => ({
                    ...draft,
                    // JSON has no word for a draft without an end.
                    expiresAt: draft.expiresAt ?? Infinity,
                }));
                used = kept.used ?? {};
                await readUnsent();
            } catch (error) {
                onError(error);
            }
        },

        /** With every new connection: also for whether the server offers them. */
        onConnected: () => refresh(true),

        /** A field was opened. Nothing tells the app about a new draft, so it asks. */
        refresh: () => refresh(),

        /** Its words are about to be put in the field. */
        use(field: string) {
            const draft = at(field, "waiting");
            if (!draft) return;
            used = { ...used, [field]: draft.id };
            publish();
            keep();
        },

        /** The field was emptied without sending: the draft is offered again. */
        release(field: string) {
            if (!(field in used)) return;
            const { [field]: _, ...others } = used;
            used = others;
            publish();
            keep();
        },

        /**
         * The text of the field is being sent. The id of the draft it came from goes with it: the
         * server erases that draft, and says who wrote the words if they are unchanged.
         */
        take(field: string): string | undefined {
            const id = at(field, "used")?.id;
            if (id === undefined) return undefined;
            leaving.add(id);
            const { [field]: _, ...others } = used;
            used = others;
            publish();
            keep();
            return id;
        },

        /** The message is on the device, and goes on from there. */
        async taken(id: string) {
            // Also when it was sent already: then it is found missing.
            waiting.add(id);
            leaving.delete(id);
            await readUnsent().catch(onError);
        },

        /** It was not sent, and the text is back in the field. */
        giveBack(field: string, id: string) {
            leaving.delete(id);
            waiting.delete(id);
            used = { ...used, [field]: id };
            publish();
            keep();
        },

        /** Hidden at once, and erased when the time to take it back is over. */
        discard(field: string) {
            // "used": the field was emptied this very moment.
            const draft = at(field, "waiting") ?? at(field, "used");
            if (!draft) return;
            discarding.set(
                draft.id,
                setTimeout(() => void erase(draft), undoMs())
            );
            publish();
        },

        /** Takes back what `discard` did. */
        undo(field: string) {
            const id = at(field, "discarded")?.id;
            if (id === undefined) return;
            clearTimeout(discarding.get(id));
            discarding.delete(id);
            publish();
        },

        /** One whose time to be taken back is not over stays: it is offered again next time. */
        stop() {
            stopped = true;
            stopHearing();
            discarding.forEach((timer) => clearTimeout(timer));
        },
    };
}

export type AppDrafts = ReturnType<typeof createAppDrafts>;

/** A run of text as it is read before it is used: a link's words cannot hide where it goes. */
const said = ({ text, href, mention }: Inline): string =>
    href && !mention && href !== text ? `${text} (${href})` : text;

const signOf = (block: Extract<Block, { kind: "text" }>): string =>
    block.role === "number"
        ? `${block.number}. `
        : block.role === "bullet"
          ? "• "
          : block.role === "check"
            ? block.checked
                ? "☑ "
                : "☐ "
            : "";

/** A draft as plain lines: everything that would be sent, to be read before it is used. */
export function draftLines(body: unknown[], words: RefWords): string {
    const line = (content: Inline[]) => content.map(said).join("");
    return readBody(body, words)
        .map((block) => {
            switch (block.kind) {
                case "text":
                    return "  ".repeat(block.depth) + signOf(block) + line(block.content);
                case "code":
                    return block.code;
                case "table":
                    return block.rows.map((row) => row.map(line).join(" | ")).join("\n");
                case "media":
                    return [block.caption, block.name, block.url]
                        .filter((part, at, parts) => part && parts.indexOf(part) === at)
                        .join(" ");
                case "divider":
                    return "—";
            }
        })
        .join("\n")
        .trim();
}

/**
 * A draft for the message field. `whole` is false when the field has no way to show all of it, as
 * with a table: then it is the plain lines the person has just read, and what is in the field is
 * still exactly what is sent.
 */
export function draftForField(body: unknown[], words: RefWords): { text: string; whole: boolean } {
    const content = editable(body, words);
    if (!content) return { text: draftLines(body, words), whole: false };
    if (content.people.length || content.emoji.length) {
        // As plain words a name would have to be found again among the people of the chat.
        const html = blocksToHtml(body, words);
        if (html !== null && sameBody(htmlToBlocks(html), body)) {
            return { text: RICH + html, whole: true };
        }
    }
    return { text: content.text, whole: true };
}
