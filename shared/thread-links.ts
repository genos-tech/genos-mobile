/** What belongs to one thread besides its messages: its tasks, its note, and whether it is muted. */
import { type Api, ApiError } from "./api";
import { paragraph } from "./capture-server";
import { type Status, statusOf } from "./task-server";
import { isUnclear } from "./tasks";

export interface ThreadPlace {
    /** The kind of its chat. */
    kind: number;
    chatId: string;
    /** The message it is about. */
    rootId: string;
}

export interface ThreadTask {
    id: string;
    displayId: string;
    title: string;
    status: Status;
}

export interface ThreadNote {
    id: string;
    title: string;
}

type Raw = Record<string, unknown>;

const PREFERENCES = "/api/v2/user/notification-preferences/";
const NOTES = "/api/v2/note/chat/";

const isRow = (value: unknown): value is Raw => value !== null && typeof value === "object";
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const idOf = (value: unknown): string | null =>
    typeof value === "number" || (typeof value === "string" && value) ? String(value) : null;

function noteOf(row: unknown): ThreadNote | null {
    const id = isRow(row) ? idOf(row.noteId) : null;
    return id === null ? null : { id, title: text((row as Raw).title).trim() };
}

export function createThreadLinks({
    api,
    teamId,
    userId,
}: {
    /** Null in a build with no servers. */
    api: Api | null;
    teamId: string;
    userId: string;
}) {
    const server = (): Api => {
        if (!api) throw new ApiError("offline");
        return api;
    };
    /** One change of the list after the other: each writes all of it. */
    let last: Promise<unknown> = Promise.resolve();
    const isIt = (one: unknown, rootId: string) =>
        isRow(one) && one.target_type === "thread" && String(one.target_id) === rootId;

    /** The threads whose note may have been made, although the answer was lost. */
    const unsure = new Set<string>();

    /** The person's own note of the thread, the first one that is no page under another. */
    async function note({ kind, chatId, rootId }: ThreadPlace): Promise<ThreadNote | null> {
        const answer = await server().get<unknown>(NOTES, {
            team_id: teamId,
            user_id: userId,
            chat_type: String(kind),
            chat_id: chatId,
            is_thread: "True",
            thread_id: rootId,
        });
        const rows = Array.isArray(answer) ? answer.filter(isRow) : [];
        return noteOf(rows.find((row) => !row.parentNoteId) ?? rows[0]);
    }

    async function makeNote({ kind, chatId, rootId }: ThreadPlace, title: string) {
        const made = noteOf(
            await server().post<unknown>(NOTES, {
                team_id: teamId,
                user_id: userId,
                parent_note_id: null,
                chat_type: kind,
                chat_id: chatId,
                is_thread: true,
                thread_id: rootId,
                title,
                body: [paragraph("")],
            })
        );
        if (!made) throw new ApiError("server");
        return made;
    }

    return {
        async muted(rootId: string): Promise<boolean> {
            const now = await server().get<{ muted_targets?: unknown } | null>(PREFERENCES);
            const list = now?.muted_targets;
            return Array.isArray(list) && list.some((one) => isIt(one, rootId));
        },

        /** `label` is what the list in the settings calls it. */
        mute({ kind, rootId }: ThreadPlace, on: boolean, label: string): Promise<void> {
            const change = async () => {
                const now = await server().get<{ muted_targets?: unknown } | null>(PREFERENCES);
                // Never written over when it cannot be understood.
                if (!Array.isArray(now?.muted_targets)) throw new ApiError("server");
                const others = (now.muted_targets as unknown[]).filter(
                    (one) => !isIt(one, rootId)
                );
                const mine = { target_type: "thread", target_id: rootId, chat_type: kind, label };
                await server().put(PREFERENCES, {
                    muted_targets: on ? [...others, mine] : others,
                });
            };
            const run = last.then(change, change);
            last = run.catch(() => {});
            return run;
        },

        /** The tasks made from the thread, oldest first, without those this person may not see. */
        async tasks({ kind, chatId, rootId }: ThreadPlace): Promise<ThreadTask[]> {
            const answer = await server().get<unknown>("/api/v2/task/getTaskByThreadId/", {
                team_id: teamId,
                chat_type: String(kind),
                chat_id: chatId,
                thread_id: rootId,
                attachments: "meta",
            });
            const rows = Array.isArray(answer) ? answer.filter(isRow) : [];
            return rows.flatMap((row) => {
                const id = idOf(row.id);
                if (id === null) return [];
                return {
                    id,
                    displayId: text(row.displayId),
                    title: text(row.title),
                    status: statusOf(row.status),
                };
            });
        },

        note,

        /**
         * For a thread without one. The server makes one for every request, and everyone in the
         * chat can open it: where an answer was lost, it is first asked whether it was made.
         */
        async addNote(place: ThreadPlace, title: string): Promise<ThreadNote> {
            const { rootId } = place;
            let made = unsure.has(rootId) ? await note(place) : null;
            if (!made) {
                try {
                    made = await makeNote(place, title);
                } catch (error) {
                    if (!isUnclear(error)) throw error;
                    unsure.add(rootId);
                    made = await note(place).catch(() => null);
                    if (!made) throw error;
                }
            }
            unsure.delete(rootId);
            return made;
        },
    };
}

export type ThreadLinks = ReturnType<typeof createThreadLinks>;
