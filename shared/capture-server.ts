/** What quick capture asks of the server: creating and taking back. */
import { type Api, ApiError } from "./api";
import type { Captured, CaptureKind, CaptureProject, CaptureSource } from "./capture";
import type { Person } from "./mentions";
import { myProjects, projectPeople } from "./projects";
import { myTeams } from "./teams";

/** The same as in the web and desktop apps: a longer first line is cut, and kept whole below. */
export const TITLE_LENGTH = 200;

export const paragraph = (text: string) => ({
    type: "paragraph",
    props: { textColor: "default", textAlignment: "left", backgroundColor: "default" },
    content: text ? [{ type: "text", text, styles: {} }] : [],
    children: [],
});

const lines = (text: string) => text.trim().split(/\r?\n/);

/** The first line is the title. */
export function titleOf(text: string): string {
    const first = lines(text)[0]!.trim();
    if (first.length <= TITLE_LENGTH) return first;
    // Not through the middle of an emoji.
    return `${first.slice(0, TITLE_LENGTH - 1).replace(/[\ud800-\udbff]$/, "")}…`;
}

/** The way back to a message, written as the web app does it. */
const linkBack = ({ href, from }: CaptureSource) => ({
    ...paragraph(""),
    content: [
        { type: "text", text: `${from}: `, styles: { italic: true } },
        { type: "link", href, content: [{ type: "text", text: href, styles: {} }] },
    ],
});

/** The lines under the title and the link back, or null when there are none. */
export function bodyOf({ text, source }: Pick<Captured, "text" | "source">) {
    const all = lines(text);
    const rest = all[0]!.trim().length > TITLE_LENGTH ? all : all.slice(1);
    const blocks = [...rest.map(paragraph), ...(source ? [linkBack(source)] : [])];
    return blocks.length ? blocks : null;
}

export function createCaptureServer(api: Api, userId: string, teamId: string) {
    const CREATE: Record<CaptureKind, (item: Captured) => Promise<unknown>> = {
        todo: async (item) => {
            const add = (tag: number | null) =>
                api.post<{ itemId?: unknown } | null>("/api/v2/todo/items/", {
                    correlation_id: item.id,
                    team_id: teamId,
                    local_date: item.day,
                    title: titleOf(item.text),
                    notes: bodyOf(item),
                    category_id: tag,
                    parent_item_id: null,
                    sort_order: 0,
                });
            const made = await add(item.tagId ?? null).catch((error: unknown) => {
                // Its tag may have been deleted since it was written: the words matter more.
                if (item.tagId && error instanceof ApiError && error.status === 400) {
                    return add(null);
                }
                throw error;
            });
            return made?.itemId;
        },
        task: async (item) => {
            const made = await api.post<{ task?: { task_id?: unknown } } | null>("/api/v2/task/", {
                correlation_id: item.id,
                team: item.project?.teamId ?? teamId,
                project: item.project?.id,
                assignee: item.person?.userId ?? null,
                reporter: userId,
                title: titleOf(item.text),
                priority: null,
                effort_level: null,
                status: "Open",
                content: bodyOf(item) ?? [paragraph("")],
                due_date: item.due,
                links: null,
                tags: [],
                parent_task_id: null,
                is_init_task: false,
                ...(item.thread && {
                    chat_type: item.thread.kind,
                    chat_id: item.thread.chatId,
                    thread_id: item.thread.rootId,
                }),
            });
            return made?.task?.task_id;
        },
        note: async (item) => {
            const made = await api.post<{ noteId?: unknown } | null>("/api/v2/note/personal/", {
                correlation_id: item.id,
                team_id: teamId,
                user_id: userId,
                parent_note_id: null,
                folder_id: null,
                title: titleOf(item.text),
                body: bodyOf(item) ?? [paragraph("")],
            });
            return made?.noteId;
        },
    };

    return {
        /** A small question, to see whether the server can be reached. */
        reach: () => myTeams(api),

        /**
         * The id of what was made. Rejects when it was not, or when that is not known. The item
         * goes with its own id, and the server keeps one item for one id: asking again is safe.
         */
        create: (item: Captured) => CREATE[item.kind](item).then((id) => String(id ?? "")),

        /** Safe to repeat: a new reminder replaces the one before. */
        remind: (itemId: string, at: number) =>
            api.post(`/api/v2/todo/items/${encodeURIComponent(itemId)}/reminder/`, {
                remindAt: new Date(at).toISOString(),
            }),

        /** Takes back what was just saved. */
        remove: (kind: CaptureKind, id: string) =>
            kind === "todo"
                ? api.delete(`/api/v2/todo/items/${encodeURIComponent(id)}/`)
                : api.delete("/api/v2/note/personal/", { team_id: teamId, note_id: id }),

        /** The projects this person can add a task to. */
        projects: (): Promise<CaptureProject[]> => myProjects(api, teamId, userId),

        /** Who a task in this project can be given to. */
        people: (projectId: number): Promise<Person[]> => projectPeople(api, projectId),
    };
}

export type CaptureServer = ReturnType<typeof createCaptureServer>;
