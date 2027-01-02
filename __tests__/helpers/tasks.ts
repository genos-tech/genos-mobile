/** The tasks with the real store and calls, and a small server that keeps the same rules. */
import { createStore, migrate } from "@/features/offline/store";
import { ApiError, type PatchApi } from "@shared/api";
import { createTaskServer } from "@shared/task-server";
import { createTasks } from "@shared/tasks";

import { nodeDatabase } from "./node-database";

type Row = Record<string, unknown>;
type Query = Record<string, string | undefined>;

export const task = (id: number, over: Row = {}): Row => ({
    id,
    displayId: `KSK-${id}`,
    title: `Task ${id}`,
    status: "Open",
    customStatusId: null,
    priority: "Normal",
    assigneeId: "me",
    assigneeName: "Mika",
    dueDate: null,
    parentTaskId: null,
    projectId: 1,
    isMilestone: false,
    milestoneId: null,
    ...over,
});

const words = (text: string) => [{ type: "paragraph", content: [{ type: "text", text }] }];
export const comment = (commentId: number, over: Row = {}): Row => ({
    commentId,
    senderId: "clara",
    senderName: "Clara Jensen",
    commentBody: words(`Comment ${commentId}`),
    tsSent: "2026-12-24 08:30:00.123456+00:00",
    ...over,
});

const ACTIVE = ["Open", "WIP", "Blocked", "Pending"];

export class FakeTaskServer {
    up = true;
    refuse = new Map<string, ApiError>();
    projects: Row[] = [
        { projectId: 1, projectName: "Kiosk launch", isJoined: true },
        { projectId: 2, projectName: "Front desk", isJoined: true, hostTeamId: "other-team" },
    ];
    /** Null: a server from before the counts. */
    counts: Row[] | null = [];
    /** Of every project, with `changed` for what a delta brings. */
    tasks: Row[] = [];
    comments: Record<string, Row[]> = {};
    statuses: Row[] = [];
    /** What getTask and the card have besides the row. */
    details: Record<string, Row> = {};
    calls: { path: string; query: Query }[] = [];
    clock = 1;
    gate: Promise<void> | null = null;

    asked = (path: string) => this.calls.filter((call) => call.path.endsWith(path));
    find = (id: unknown) => this.tasks.find((row) => String(row.id) === String(id));
    /** Changes one and remembers when. */
    change(id: number, over: Row) {
        this.clock += 1;
        Object.assign(this.find(id)!, over, { changed: this.clock });
    }

    /** What this person asked to be reminded of. */
    reminders: Row[] = [];

    notes: Row[] = [];
    history: Row[] = [];

    milestones: Row[] = [];
    sprints: Row[] = [];

    /** What this person muted. */
    mutes: Row[] = [];

    /** The fields the project added. */
    fields: Row[] = [];

    /** What was written, in the order it came. */
    written: { path: string; body: Row }[] = [];
    /** It does its work, but its answer is lost on the way. */
    lose = false;
    /** A status of the project that was turned off: no task can be given it. */
    off: number | null = null;
    /** Holds back what is written. */
    slow: Promise<void> | null = null;

    private async write(path: string, body: Row) {
        if (!this.up) throw new ApiError("offline", undefined, false, true);
        this.written.push({ path, body });
        await this.slow;
        const no = this.refuse.get(`write ${path}`);
        if (no) throw no;
        if (path.endsWith("notification-preferences/")) return;
        if (path.endsWith("/reminder/")) return;
        // Who works on a milestone. What the card then says is for the test to set.
        if (path.startsWith("patch /api/v2/milestone/")) return;
        if (path === "/api/v2/note/task/") {
            const note = { noteId: 500 + this.notes.length, parentNoteId: null };
            this.notes.push(note);
            return note;
        }
        if (path === "/api/v2/milestone/") {
            const made = 900 + this.milestones.length;
            const row = {
                project_id: String(body.project_id),
                projectId: body.project_id,
                milestoneId: made,
                taskId: made,
                title: body.title,
                status: "Open",
                dueDate: body.due_date,
                sprintId: body.sprint_id,
                tasksTotal: 0,
                tasksClosed: 0,
            };
            this.milestones.push(row);
            // It does its work, but its answer is lost on the way.
            if (this.lose) throw new ApiError("server", 502);
            return { milestone: row };
        }
        const { task_id: id, ...fields } = body;
        if (this.off !== null && fields.custom_status === this.off)
            throw new ApiError("rejected", 400, true);
        if (path === "/api/v2/task/" && id === undefined) {
            if (!this.tasks.some((row) => row.correlationId === fields.correlation_id)) {
                const parent = this.find(String(fields.parent_task_id))!;
                this.tasks.push({
                    ...parent,
                    id: 500 + this.tasks.length,
                    title: fields.title,
                    status: "Open",
                    assigneeId: null,
                    assigneeName: null,
                    parentTaskId: fields.parent_task_id,
                    isMilestone: false,
                    correlationId: fields.correlation_id,
                });
            }
        } else if (path === "/api/v2/task/") {
            const own: Record<string, string> = {
                custom_status: "customStatusId",
                assignee: "assigneeId",
                due_date: "dueDate",
                effort_level: "effortLevel",
                custom_field_values: "customFieldValues",
            };
            // Read back as the server gives it: people with their names.
            const given = (name: string, value: unknown) =>
                name === "collaborators"
                    ? (value as string[]).map((userId) => ({ userId, userName: userId }))
                    : value;
            // What a test put beside the task changes with it.
            const beside = this.details[String(id)]?.task as Row | undefined;
            for (const [name, value] of Object.entries(fields)) {
                const read = own[name] ?? name;
                if (beside && read in beside) beside[read] = given(name, value);
            }
            this.change(
                Number(id),
                Object.fromEntries(
                    Object.entries(fields).map(([name, value]) => [
                        own[name] ?? name,
                        given(name, value),
                    ])
                )
            );
            const names: Record<string, string> = {
                me: "Mika",
                ben: "Ben",
                clara: "Clara Jensen",
            };
            const chosen = names[fields.assignee as string];
            if (chosen) this.find(id)!.assigneeName = chosen;
        } else {
            const all = (this.comments[String(id)] ??= []);
            // The server keeps the fields of a body in an order of its own.
            const turned = (fields.comment_body as Row[]).map((block) =>
                Object.fromEntries(Object.entries(block).reverse())
            );
            all.push(
                comment(100 + all.length, {
                    senderId: "me",
                    senderName: "Mika",
                    commentBody: turned,
                })
            );
        }
        if (this.lose) throw new ApiError("offline");
        return {};
    }

    /** A reaction, or the new words of a comment. */
    /** By the task's id: its repeat, as the server's answer has it. */
    repeats: Record<string, Row | null> = {};
    planAllows = true;

    private async repeatWrite(method: "put" | "patch" | "delete", path: string, body: Row) {
        if (!this.up) throw new ApiError("offline", undefined, false, true);
        this.written.push({ path: `${method} ${path}`, body });
        await this.slow;
        const no = this.refuse.get(`write ${path}`);
        if (no) throw no;
        const id = path.split("/").at(-3)!;
        if (method === "delete") this.repeats[id] = null;
        else if (method === "patch") {
            this.repeats[id] = { ...this.repeats[id], state: body.paused ? "paused" : "active" };
        } else {
            this.repeats[id] = {
                state: "active",
                date: "2026-12-25",
                ...this.repeats[id],
                ...body,
            };
        }
    }

    private async amend(method: "post" | "put" | "delete", path: string, fields: Row) {
        if (!this.up) throw new ApiError("offline", undefined, false, true);
        this.written.push({ path: `${method} ${path}`, body: fields });
        await this.slow;
        const no = this.refuse.get(`write ${path}`);
        if (no) throw no;
        const all = (this.comments[String(fields.task_id)] ??= []);
        const at = all.findIndex((one) => String(one.commentId) === String(fields.comment_id));
        if (at < 0) throw new ApiError("not-found", 404, true);
        const one = all[at]!;
        const reactions = ((one.reactions as Row[]) ?? []).filter(
            (r) => !(r.emoji === fields.reaction_emoji && (r.sender as Row).userId === "me")
        );
        if (path.endsWith("reaction/")) {
            const mine = {
                id: 900,
                emoji: fields.reaction_emoji,
                sender: { userId: "me", userName: "Mika" },
            };
            all[at] = {
                ...one,
                reactions: method === "post" ? [...reactions, mine] : reactions,
            };
        } else if (method === "put") {
            all[at] = { ...one, commentBody: fields.comment_body };
        } else {
            all.splice(at, 1);
        }
    }

    private card(row: Row): Row {
        const detail = this.details[String(row.id)] ?? {};
        return {
            kind: row.isMilestone ? "milestone" : "task",
            ...row,
            id: undefined,
            taskId: row.id,
            project: { projectId: row.projectId, projectName: this.nameOf(row.projectId) },
            assignee: row.assigneeId
                ? { userId: row.assigneeId, userName: row.assigneeName }
                : null,
            excerpt: "The start of it",
            milestone: null,
            parent: null,
            blockedBy: [],
            ...(detail.card as Row),
        };
    }

    private nameOf = (id: unknown) =>
        String(this.projects.find((one) => one.projectId === id)?.projectName ?? "");

    private answer(path: string, query: Query): unknown {
        const live = this.tasks.filter((row) => !row.isDeleted);
        const inProject = (row: Row) => String(row.projectId) === query.project_id;
        switch (path) {
            case "/api/v2/project/projects/":
                return this.projects;
            case "/api/v2/project/task-counts/":
                if (!this.counts) throw new ApiError("not-found", 404, false);
                return { counts: this.counts };
            case "/api/v2/task/getMyAssignedTasks/":
                // As it is today: every status, and `statuses` is not known.
                return live.filter((row) => row.assigneeId === "me");
            case "/api/v2/task/getProjectTasks/": {
                const own = this.projects.find(
                    (one) => String(one.projectId) === query.project_id
                );
                if (query.team_id !== (own?.hostTeamId ?? "t")) {
                    throw new ApiError("not-found", 404, true);
                }
                const active = live.filter(
                    (row) => inProject(row) && ACTIVE.includes(row.status as string)
                );
                const tasks = query.since
                    ? this.tasks.filter(
                          (row) => inProject(row) && Number(row.changed ?? 0) > Number(query.since)
                      )
                    : live.filter((row) => inProject(row));
                return {
                    server_time: String(this.clock),
                    force_full_reload: false,
                    data: {
                        tasks,
                        totalCount: active.length,
                        idSum: active.reduce((sum, row) => sum + Number(row.id), 0),
                    },
                };
            }
            case "/api/v2/task/childTasks/":
                return live.filter((row) => String(row.parentTaskId) === query.current_task_id);
            case "/api/v3/tasks/cards/": {
                const row = this.find(query.ids);
                return { cards: row && !row.isDeleted ? [this.card(row)] : [] };
            }
            case "/api/v2/task/getTask/": {
                const row = this.find(query.task_id)!;
                return [
                    {
                        ...row,
                        status: { status: row.status, color: "x" },
                        priority: { priority: row.priority },
                        assignee: { userId: row.assigneeId, userName: row.assigneeName },
                        project: { projectId: row.projectId, projectName: "" },
                        body: words("What it is about"),
                        links: [],
                        attachments: [],
                        ...(this.details[String(row.id)]?.task as Row),
                    },
                ];
            }
            case "/api/v2/project/tag/":
                return [
                    { tagName: "bug", tagColor: "#fee2e2", tagTextColor: "#991b1b" },
                    { tagName: "frontend", tagColor: "#dbeafe", tagTextColor: "#1e40af" },
                ];
            case "/api/v2/user/notification-preferences/":
                return { muted_targets: this.mutes };
            case "/api/v2/task/reminders/":
                return { reminders: this.reminders };
            case "/api/v2/note/task/":
                return this.notes;
            case "/api/v2/milestone/list/":
                return { milestones: this.milestones.filter(inProject) };
            case "/api/v2/sprint/list/":
                return { sprints: this.sprints.filter(inProject) };
            case "/api/v2/task/activity/":
                return this.history;
            case "/api/v2/project/custom-fields/":
                return { fields: this.fields };
            case "/api/v2/project/members/":
                return {
                    project_members: [
                        { attendee__id: "me", attendee__username: "Mika" },
                        { attendee__id: "ben", attendee__username: "Ben" },
                        { attendee__id: "clara", attendee__username: "Clara Jensen" },
                    ],
                };
            case "/api/v2/task/dependency/":
                return { blocking: [], blockedBy: this.details[query.task_id!]?.blockers ?? [] };
            case "/api/v2/task/comment/":
                if (!this.find(query.task_id)) throw new ApiError("not-found", 404, true);
                return this.comments[query.task_id!] ?? [];
            case "/api/v2/search/tasks/": {
                const from = Number(query.offset);
                const size = Number(query.limit);
                const found = live.filter(
                    (row) =>
                        String(row.title).toLowerCase().includes(query.q!.toLowerCase()) &&
                        (!query.project_id || inProject(row)) &&
                        (!query.assignee_id || row.assigneeId === query.assignee_id) &&
                        (!query.milestone_id ||
                            (String(row.milestoneId) === query.milestone_id &&
                                !row.isMilestone)) &&
                        (!query.statuses || query.statuses.split(",").includes(String(row.status)))
                );
                return {
                    results: found.slice(from, from + size).map((row) => ({
                        ...row,
                        id: undefined,
                        taskId: row.id,
                        projectName: this.nameOf(row.projectId),
                        status: { status: row.status },
                    })),
                    hasMore: from + size < found.length,
                };
            }
        }
        const repeat = /^\/api\/v2\/task\/(\d+)\/repeat\/$/.exec(path);
        if (repeat) {
            return { repeat: this.repeats[repeat[1]!] ?? null, planAllows: this.planAllows };
        }
        if (/^\/api\/v2\/projects\/\d+\/statuses\/$/.test(path)) {
            return { statuses: this.statuses };
        }
        throw new Error(`no such call: ${path}`);
    }

    api = {
        get: async <T>(path: string, query: Query = {}) => {
            this.calls.push({ path, query });
            if (!this.up) throw new ApiError("offline");
            const no = [...this.refuse].find(([part]) => path.endsWith(part))?.[1];
            if (no) throw no;
            const answer = this.answer(path, query);
            await this.gate;
            // Its own copy, as from a network.
            return JSON.parse(JSON.stringify(answer)) as T;
        },
        put: (path: string, body: Row) =>
            path.endsWith("repeat/")
                ? this.repeatWrite("put", path, body)
                : path.endsWith("comment/")
                  ? this.amend("put", path, body)
                  : this.write(path, body),
        patch: (path: string, body: Row) =>
            path.startsWith("/api/v2/milestone/")
                ? this.write(`patch ${path}`, body)
                : this.repeatWrite("patch", path, body),
        post: (path: string, body: Row) =>
            path.endsWith("reaction/") ? this.amend("post", path, body) : this.write(path, body),
        delete: (path: string, query: Query) => {
            if (path.endsWith("repeat/")) return this.repeatWrite("delete", path, {});
            return /dependency\/|attachment\/|reminder\//.test(path)
                ? this.write(`delete ${path}`, { task_id: 0 })
                : this.amend("delete", path, query);
        },
    } as unknown as PatchApi;
}

const open: (() => unknown)[] = [];
export const stopTasks = () => open.splice(0).forEach((close) => close());

export async function testTasks(server: FakeTaskServer | null, db = nodeDatabase()) {
    await migrate(db);
    const store = createStore(db);
    const errors: unknown[] = [];
    const tasks = createTasks({
        store,
        server: server && createTaskServer(server.api, "t", "me"),
        onError: (error) => errors.push(error),
    });
    open.push(tasks.stop);
    return { tasks, store, errors, db };
}
