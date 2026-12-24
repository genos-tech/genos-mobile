/** What quick capture asks of the server: creating, finding again, and taking back. */
import type { Api } from "./api";
import type { Captured, CaptureKind, CaptureProject } from "./capture";
import type { Person } from "./mentions";
import { myTeams } from "./teams";

/** The same as in the web and desktop apps: a longer first line is cut, and kept whole below. */
export const TITLE_LENGTH = 200;

/** The phone waits 30 seconds for an answer, and the server never works longer than 60. */
export const SETTLED_MS = 120_000;
/** The clocks of the phone and the server are not further apart than this. */
const CLOCKS_MS = 10 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

const paragraph = (text: string) => ({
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

/** The lines under the title, or null when there are none. */
function bodyOf(text: string) {
    const all = lines(text);
    const rest = all[0]!.trim().length > TITLE_LENGTH ? all : all.slice(1);
    return rest.length ? rest.map(paragraph) : null;
}

/** Python writes "2026-03-04 09:00:00.123456+00:00", which not every JavaScript engine reads. */
const timeOf = (value: unknown): number =>
    Date.parse(
        String(value)
            .replace(" ", "T")
            .replace(/(\.\d{3})\d+/, "$1")
    );

type Row = Record<string, unknown>;
const rowsOf = (value: unknown): Row[] =>
    Array.isArray(value) ? value.filter((row) => row !== null && typeof row === "object") : [];

export function createCaptureServer(api: Api, userId: string, teamId: string) {
    const CREATE: Record<CaptureKind, (item: Captured) => Promise<unknown>> = {
        todo: async (item) => {
            const made = await api.post<{ itemId?: unknown } | null>("/api/v2/todo/items/", {
                team_id: teamId,
                local_date: item.day,
                title: titleOf(item.text),
                notes: bodyOf(item.text),
                category_id: null,
                parent_item_id: null,
                sort_order: 0,
            });
            return made?.itemId;
        },
        task: async (item) => {
            const made = await api.post<{ task?: { task_id?: unknown } } | null>("/api/v2/task/", {
                team: item.project?.teamId ?? teamId,
                project: item.project?.id,
                assignee: item.person?.userId ?? null,
                reporter: userId,
                title: titleOf(item.text),
                priority: null,
                effort_level: null,
                status: "Open",
                content: bodyOf(item.text) ?? [paragraph("")],
                due_date: item.due,
                links: null,
                tags: [],
                parent_task_id: null,
                is_init_task: false,
            });
            return made?.task?.task_id;
        },
        note: async (item) => {
            const made = await api.post<{ noteId?: unknown } | null>("/api/v2/note/personal/", {
                team_id: teamId,
                user_id: userId,
                parent_note_id: null,
                folder_id: null,
                title: titleOf(item.text),
                body: bodyOf(item.text) ?? [paragraph("")],
            });
            return made?.noteId;
        },
    };

    /** Everything that could be the item: its id, its title, and when it was made or changed. */
    const LIST: Record<CaptureKind, (item: Captured) => Promise<Row[]>> = {
        todo: async (item) => {
            const answer = await api.get<{ groups?: unknown } | null>("/api/v2/todo/groups/", {
                team_id: teamId,
                // Its own day whole: it may have been ticked off since.
                done_since:
                    item.day ?? new Date(item.createdAt - DAY_MS).toISOString().slice(0, 10),
            });
            if (!Array.isArray(answer?.groups)) throw new Error("not a list of to-dos");
            return rowsOf(answer.groups)
                .flatMap((group) => rowsOf(group.items))
                .map((row) => ({ id: row.itemId, title: row.title, at: row.tsCreatedAt }));
        },
        task: async (item) => {
            // Only what is new or changed since a day ago: small in a large project, too.
            const since = (item.triedAt ?? item.createdAt) - DAY_MS;
            const answer = await api.get<{ data?: { tasks?: unknown } } | null>(
                "/api/v2/task/getProjectTasks/",
                {
                    team_id: item.project?.teamId ?? teamId,
                    project_id: String(item.project?.id),
                    since: new Date(since).toISOString(),
                }
            );
            if (!Array.isArray(answer?.data?.tasks)) throw new Error("not a list of tasks");
            return (
                rowsOf(answer.data.tasks)
                    // Its own day has no time, and an older one may just have been changed.
                    .filter((row) => !row.isDeleted && timeOf(row.createdDate) >= since - DAY_MS)
                    .map((row) => ({ id: row.id, title: row.title, at: row.updatedAt }))
            );
        },
        note: async () => {
            const answer = await api.get<unknown>("/api/v2/note/personal/meta/", {
                team_id: teamId,
                user_id: userId,
            });
            if (!Array.isArray(answer)) throw new Error("not a list of notes");
            return rowsOf(answer).map((row) => ({
                id: row.noteId,
                title: row.title,
                at: row.tsCreated,
            }));
        },
    };

    /** The list of tasks says when one was changed; only its history says when it was made. */
    async function madeAt(item: Captured, row: Row): Promise<number> {
        if (item.kind !== "task") return timeOf(row.at);
        const history = rowsOf(
            await api.get<unknown>("/api/v2/task/activity/", {
                team_id: item.project?.teamId ?? teamId,
                task_id: String(row.id),
                limit: "200",
            })
        );
        const made = history.find((one) => one.actionType === "created");
        const by = (made?.actor as { userId?: unknown } | null | undefined)?.userId;
        return made && by === userId ? timeOf(made.tsCreatedAt) : Number.NaN;
    }

    return {
        /** A small question, to see whether the server can be reached. */
        reach: () => myTeams(api),

        /** The id of what was made. Rejects when it was not, or when that is not known. */
        create: (item: Captured) => CREATE[item.kind](item).then((id) => String(id ?? "")),

        /**
         * Whether the server has it, asked after an answer was lost: the routes take no id of
         * ours. `known` are the ids of what this phone saved before, with perhaps the same title.
         * "unclear" when something of that title is there, but not from that moment.
         */
        async find(item: Captured, known: string[]): Promise<{ id: string } | "none" | "unclear"> {
            const title = titleOf(item.text);
            const same = (await LIST[item.kind](item)).filter(
                (row) => row.title === title && !known.includes(`${item.kind}:${row.id}`)
            );
            const sent = item.triedAt ?? item.createdAt;
            for (const row of same) {
                // A task that was not touched since then was not made then either.
                if (!(timeOf(row.at) >= sent - CLOCKS_MS)) continue;
                const after = (await madeAt(item, row)) - sent;
                if (after >= -CLOCKS_MS && after <= SETTLED_MS + CLOCKS_MS) {
                    return { id: String(row.id) };
                }
            }
            return same.length ? "unclear" : "none";
        },

        /** Whether the item with this id is still there. */
        has: async (item: Captured, id: string) =>
            (await LIST[item.kind](item)).some((row) => String(row.id) === id),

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
        async projects(): Promise<CaptureProject[]> {
            const answer = await api.get<unknown>("/api/v2/project/projects/", {
                team_id: teamId,
                attendee_id: userId,
            });
            if (!Array.isArray(answer)) throw new Error("not a list of projects");
            return rowsOf(answer).flatMap((row) =>
                typeof row.projectId === "number" && row.isJoined === true && !row.archived
                    ? [
                          {
                              id: row.projectId,
                              name: String(row.projectName ?? ""),
                              // A project another team shares belongs to that team.
                              ...(typeof row.hostTeamId === "string" && {
                                  teamId: row.hostTeamId,
                              }),
                          },
                      ]
                    : []
            );
        },

        /** Who a task in this project can be given to. */
        async people(projectId: number): Promise<Person[]> {
            const answer = await api.get<{ project_members?: unknown } | null>(
                "/api/v2/project/members/",
                { project_id: String(projectId) }
            );
            return rowsOf(answer?.project_members).flatMap((row) =>
                typeof row.attendee__id === "string"
                    ? [{ userId: row.attendee__id, name: String(row.attendee__username ?? "") }]
                    : []
            );
        },
    };
}

export type CaptureServer = ReturnType<typeof createCaptureServer>;
