/** What the task screens ask of the server, as small rows of our own. */
import { type AskAction, NO_ASKS, readAsks, type TaskAsks } from "./ai-asks";
import { ApiError, type PatchApi } from "./api";
import type { MediaKind } from "./body";
import { paragraph } from "./capture-server";
import type { Person } from "./mentions";
import type { Reaction } from "./reactions";
import { type Project, myProjects, projectPeople } from "./projects";
import { type ViaApp, viaApp } from "./via-app";
import {
    type RepeatAnswer,
    type RepeatRule,
    ruleBody,
    type TaskRepeat,
    type TaskRepeatBrief,
    toRepeat,
    toRepeatBrief,
} from "./task-repeat";

/** In the order of the web app. */
export const STATUSES = [
    "Open",
    "WIP",
    "Blocked",
    "Pending",
    "Closed",
    "Rejected",
    "Deleted",
] as const;
export type Status = (typeof STATUSES)[number];
/** Work that is not finished. */
export const ACTIVE: readonly Status[] = ["Open", "WIP", "Blocked", "Pending"];

export interface TaskRow {
    id: string;
    /** "KSK-214" */
    displayId: string;
    title: string;
    status: Status;
    /** The project's own name for that status. */
    customStatus: number | null;
    priority: string | null;
    assignee: { userId: string; name: string } | null;
    /** "2026-03-04" */
    due: string | null;
    parentId: string | null;
    projectId: number | null;
    /** "" where it is not known. */
    projectName: string;
    isMilestone: boolean;
    milestoneId: number | null;
    /** Missing in a page kept by an older version of the app. */
    sprintId?: number | null;
    /** Null: it does not repeat. Missing: not known, or the server does not offer it. */
    repeat?: TaskRepeatBrief | null;
}

/** One status as a project calls it. */
export interface CustomStatus {
    id: number;
    name: string;
    /** The status it stands for. */
    status: Status;
    /** What a task without a name of its own is called. */
    isDefault: boolean;
    /** Turned off: tasks that have it keep it, and no other gets it. */
    isOff: boolean;
    /** "#rrggbb" where the project gave it one, else "". */
    color?: string;
    /** Set on a status that every project is set up with. */
    builtinKey?: string;
}

/** From the least urgent one: a list of choices goes up. Lists of tasks put the most urgent first. */
export const PRIORITIES = ["Minimal", "Low", "Normal", "High", "Critical"] as const;

/** From the smallest, as in the web app. */
export const EFFORTS = ["Minimal", "Low", "Moderate", "High", "Extensive"] as const;

/** A label of a project, in the colours it has on the website. */
export interface Tag {
    name: string;
    color: string;
    textColor: string;
}

const toTags = (value: unknown): Tag[] =>
    rowsOf(value).flatMap(({ tagName, tagColor, tagTextColor }) =>
        text(tagName)
            ? { name: text(tagName), color: text(tagColor), textColor: text(tagTextColor) }
            : []
    );

/** What a person changes of a task: only the fields that are there. */
export interface TaskChange {
    title?: string;
    /** All of them: what is left out is taken off. */
    tags?: Tag[];
    /** With the project's own name for it, where it has names. */
    status?: { status: Status; customStatus: number | null };
    priority?: string;
    effort?: string;
    assignee?: Person;
    /** Null takes the date away. */
    due?: string | null;
    start?: string | null;
    /** All of them: who is left out is taken off. */
    collaborators?: Person[];
    /**
     * The list as the person saw it when they chose. With it, only what they added or took off is
     * changed on what the server has: another may have changed it meanwhile.
     */
    tagsWas?: Tag[];
    collaboratorsWas?: Person[];
}

const dayIn = (value: unknown): string | null =>
    /^\d{4}-\d{2}-\d{2}/.exec(text(value))?.[0] ?? null;
/** One field of a task: its new value, or for a tag field the options ticked and unticked. */
export type FieldChange = { value: string | null } | { add: string[]; remove: string[] };

/** What the person added to and took off `was` to get `want`, done to `theirs`. */
function merged<T>(theirs: T[], was: T[], want: T[], key: (one: T) => string): T[] {
    const before = new Set(was.map(key));
    const after = new Set(want.map(key));
    const kept = theirs.filter((one) => !before.has(key(one)) || after.has(key(one)));
    const there = new Set(kept.map(key));
    return [...kept, ...want.filter((one) => !before.has(key(one)) && !there.has(key(one)))];
}

const peopleOf = (value: unknown): Person[] =>
    rowsOf(value).flatMap(({ userId, userName }) =>
        text(userId) ? { userId: text(userId), name: text(userName) } : []
    );

/** Another task or a milestone that a task names. */
export interface TaskRef {
    id: string;
    displayId: string;
    title: string;
}

export interface TaskComment {
    id: number;
    by: { userId: string; name: string };
    body: unknown[];
    at: number;
    /** The AI app it was written through. Missing in a page kept by an older version of the app. */
    app?: ViaApp;
    /** Missing, as `messageId` is, in a page kept by an older version of the app. */
    reactions?: Reaction[];
    /** The chat message that repeats it: a flag and a reminder hang on that. */
    messageId?: string | null;
}

/** A field that a project added to its tasks. */
export interface CustomField {
    id: number;
    name: string;
    type: "tag" | "text" | "date" | "member";
    options: { id: string; label: string; color: string; textColor: string }[];
}

/** By the field's id. A tag field holds the ids of its options, the others one string. */
export type FieldValues = Record<string, string | string[]>;

/** One entry of a task's history. */
export interface Change {
    id: number;
    action: string;
    /** What it became, where that is a word, a day or a name. */
    value: string;
    by: string;
    at: number;
}

export interface Milestone {
    id: number;
    /** Its own task: the screen that shows it, and its tasks. */
    taskId: string;
    title: string;
    status: Status;
    customStatus: number | null;
    due: string | null;
    sprintId: number | null;
    /** Its tasks, and how many of them are finished. */
    total: number;
    closed: number;
}

export interface Sprint {
    id: number;
    name: string;
    /** Its first and last day. */
    start: string;
    end: string;
    archived: boolean;
}

/** The milestones and sprints of a project. */
export interface ProjectPlan {
    milestones: Milestone[];
    sprints: Sprint[];
}

export interface NewMilestone {
    title: string;
    due: string | null;
    sprintId: number | null;
}

export interface TaskPage {
    task: TaskRow & {
        /** As on a row, with all that the server says of it. */
        repeat?: TaskRepeat | null;
        /** How much work it is. Missing in a page kept by an older version of the app. */
        effort?: string | null;
        /** Missing when they are not known, as in a page kept by an older version of the app. */
        tags?: Tag[];
        /** Missing as `tags` is. */
        start?: string | null;
        collaborators?: Person[];
        /** The names of who works on it, for a milestone, and how many more there are. */
        assignees: string[];
        moreAssignees: number;
        /** Those of `assignees`, with their ids. Missing in a page kept by an older version. */
        assigneePeople?: Person[];
        body: unknown[];
        milestone: TaskRef | null;
        parent: TaskRef | null;
        blockedBy: TaskRef[];
        /** Missing, as `edges` is, in a page kept by an older version of the app. */
        blocking?: TaskRef[];
        /** Missing where they are not known, as `tags` is: none must not be written over them. */
        values?: FieldValues;
        /** The chat thread that talks about it, when there is one. */
        thread?: { chatId: string; threadId: string } | null;
        /** By the other task's id: what takes that "blocks" away. */
        edges?: Record<string, number>;
        links: { title: string; url: string }[];
        /** `id` is missing in a page kept by an older version of the app. */
        files: { id?: number; name: string; url: string; kind: MediaKind }[];
    };
    children: TaskRow[];
    /** How many of the tasks under it are finished, of how many. */
    done: { closed: number; total: number };
    comments: TaskComment[];
    /** The asks of an AI app in its comments. Missing where they are not known. */
    asks?: TaskAsks;
    /** The project's own names. */
    statuses: CustomStatus[];
}

export interface ProjectPage {
    /** "" for a project that this person is not in. */
    name: string;
    rows: TaskRow[];
    statuses: CustomStatus[];
    /** The next answer brings only what changed after this. */
    since: string;
}

export interface Found {
    rows: TaskRow[];
    more: boolean;
}

type Raw = Record<string, unknown>;
const isRow = (value: unknown): value is Raw => value !== null && typeof value === "object";
const rowsOf = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isRow) : []);
const listOf = (value: unknown, what: string): Raw[] => {
    if (!Array.isArray(value)) throw new Error(`not a list of ${what}`);
    return rowsOf(value);
};
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const idOf = (value: unknown): string | null =>
    typeof value === "number" || (typeof value === "string" && value) ? String(value) : null;
const numberOf = (value: unknown): number | null => (typeof value === "number" ? value : null);

/** Some routes answer with the name alone, others wrap it: `{ status: "WIP", color: … }`. */
const named = (value: unknown, field: string): string => text(isRow(value) ? value[field] : value);

export const statusOf = (value: unknown): Status => {
    const name = named(value, "status").toLowerCase();
    return STATUSES.find((status) => status.toLowerCase() === name) ?? "Open";
};

function personOf(row: Raw): TaskRow["assignee"] {
    const { assignee } = row;
    const userId = isRow(assignee) ? assignee.userId : row.assigneeId;
    const name = isRow(assignee) ? assignee.userName : row.assigneeName;
    return typeof userId === "string" && userId ? { userId, name: text(name) } : null;
}

function toRow(row: Raw): TaskRow | null {
    const id = idOf(row.id ?? row.taskId);
    if (!id) return null;
    const { project } = row;
    return {
        id,
        displayId: text(row.displayId),
        title: text(row.title),
        status: statusOf(row.status),
        customStatus: numberOf(row.customStatusId),
        priority: named(row.priority, "priority") || null,
        assignee: personOf(row),
        due: /^\d{4}-\d{2}-\d{2}/.exec(text(row.dueDate))?.[0] ?? null,
        parentId: idOf(row.parentTaskId),
        projectId: numberOf(isRow(project) ? project.projectId : row.projectId),
        projectName: text(isRow(project) ? project.projectName : row.projectName),
        isMilestone: row.isMilestone === true,
        milestoneId: numberOf(row.milestoneId),
        sprintId: numberOf(row.sprintId),
        ...(row.repeat !== undefined && { repeat: toRepeatBrief(row.repeat) }),
    };
}

const repeatAnswer = (answer: Raw | null): RepeatAnswer => ({
    repeat: toRepeat(answer?.repeat),
    planAllows: answer?.planAllows !== false,
});

const toRows = (rows: Raw[]): TaskRow[] => rows.flatMap((row) => toRow(row) ?? []);

function toRef(value: unknown): TaskRef | null {
    if (!isRow(value)) return null;
    const id = idOf(value.taskId);
    return id ? { id, displayId: text(value.displayId), title: text(value.title) } : null;
}

/** Python writes "2026-03-04 09:00:00.123456+00:00", which not every JavaScript engine reads. */
const timeOf = (value: unknown): number =>
    Date.parse(
        text(value)
            .replace(" ", "T")
            .replace(/(\.\d{3})\d+/, "$1")
    ) || 0;

function kindOf(file: Raw): MediaKind {
    const type = text(file.type).toLowerCase();
    const kind = (["image", "video", "audio"] as const).find((one) => type.startsWith(one));
    return type === "image/gif" ? "gif" : (kind ?? "file");
}

/** The server does not give this one, for a reason that does not go away by asking again. */
const isRefused = (error: unknown): boolean =>
    error instanceof ApiError &&
    (error.fromApi || (error.kind === "rejected" && error.status !== undefined));

const isActive = (row: TaskRow) => ACTIVE.includes(row.status);

/** The rows that are not finished, with everything above them: a closed parent closes them. */
function wanted(rows: TaskRow[]): TaskRow[] {
    const byId = new Map(rows.map((row) => [row.id, row]));
    const keep = new Set<string>();
    for (const row of rows) {
        if (!isActive(row) && !row.isMilestone) continue;
        for (let one: TaskRow | undefined = row; one && !keep.has(one.id); ) {
            keep.add(one.id);
            one = one.parentId ? byId.get(one.parentId) : undefined;
        }
    }
    return rows.filter((row) => keep.has(row.id));
}

/** How many a search gives at once, and how often it is asked for more of one milestone. */
const PAGE = 50;
const MOST_PAGES = 6;

/** An id of a chat or a message: the server writes -1 for none. */
const isId = (value: unknown) => typeof value === "string" && !!value && value !== "-1";

const PREFERENCES = "/api/v2/user/notification-preferences/";

export function createTaskServer(api: PatchApi, teamId: string, userId: string) {
    let known: Promise<Project[]> | null = null;

    const projects = () => {
        const asked = myProjects(api, teamId, userId);
        known = asked;
        // One that failed is asked again next time.
        asked.catch(() => {
            if (known === asked) known = null;
        });
        return asked;
    };

    /** Undefined for a project that this person is not in. */
    async function projectOf(id: number): Promise<Project | undefined> {
        const find = (list: Project[]) => list.find((project) => project.id === id);
        const before = known && find(await known);
        // It may be newer than the list.
        return before ?? find(await projects());
    }

    /** The team a project belongs to. The server finds a shared one only by its own team. */
    const teamOf = async (projectId: number): Promise<string> =>
        (await projectOf(projectId))?.teamId ?? teamId;

    async function statuses(projectId: number): Promise<CustomStatus[]> {
        const answer = await api
            .get<{ statuses?: unknown } | null>(`/api/v2/projects/${projectId}/statuses/`)
            .catch((error: unknown) => {
                // Not for someone who only has the task. Then it goes by the usual name.
                if (error instanceof ApiError && error.fromApi) return null;
                throw error;
            });
        return rowsOf(answer?.statuses)
            .filter((row) => typeof row.statusId === "number" && text(row.name))
            .map((row) => ({
                id: row.statusId as number,
                name: text(row.name),
                status: statusOf(row.category),
                isDefault: row.isDefault === true && row.isArchived !== true,
                isOff: row.isArchived === true,
                color: /^#[0-9a-f]{6}$/i.test(text(row.color)) ? text(row.color) : "",
                builtinKey: text(row.builtinKey),
            }));
    }

    async function projectRows(projectId: number, since?: string) {
        const answer = await api.get<{
            server_time?: unknown;
            force_full_reload?: unknown;
            data?: { tasks?: unknown; totalCount?: unknown; idSum?: unknown };
        } | null>("/api/v2/task/getProjectTasks/", {
            team_id: await teamOf(projectId),
            project_id: String(projectId),
            statuses: ACTIVE.join(","),
            since,
        });
        return {
            raw: listOf(answer?.data?.tasks, "tasks"),
            since: text(answer?.server_time),
            whole: !since || answer?.force_full_reload === true,
            count: answer?.data?.totalCount,
            sum: answer?.data?.idSum,
        };
    }

    async function allRows(projectId: number, before?: ProjectPage) {
        if (before?.since) {
            const change = await projectRows(projectId, before.since);
            if (change.whole) return { rows: wanted(toRows(change.raw)), since: change.since };
            const rows = new Map(before.rows.map((row) => [row.id, row]));
            for (const raw of change.raw) {
                const row = toRow(raw);
                if (!row) continue;
                if (raw.isDeleted === true) rows.delete(row.id);
                else rows.set(row.id, row);
            }
            // The server says what should be here now. If it is not, everything comes again.
            const active = [...rows.values()].filter(isActive);
            const sum = active.reduce((total, row) => total + Number(row.id), 0);
            if (active.length === change.count && sum === change.sum) {
                return { rows: wanted([...rows.values()]), since: change.since };
            }
        }
        const { raw, since } = await projectRows(projectId);
        return { rows: wanted(toRows(raw)), since };
    }

    async function search(
        query: string,
        { projectId, statuses: only, assigneeId, milestoneId, offset = 0 }: SearchOptions = {}
    ): Promise<Found> {
        const answer = await api.get<{ results?: unknown; hasMore?: unknown } | null>(
            "/api/v2/search/tasks/",
            {
                team_id: teamId,
                q: query,
                project_id: projectId === undefined ? undefined : String(projectId),
                statuses: only?.join(","),
                assignee_id: assigneeId,
                milestone_id: milestoneId === undefined ? undefined : String(milestoneId),
                limit: String(PAGE),
                offset: String(offset),
            }
        );
        return {
            rows: toRows(listOf(answer?.results, "tasks")),
            more: answer?.hasMore === true,
        };
    }

    /** The task as the server has it now, for a change that is made on it. */
    async function stored(id: string): Promise<Raw> {
        const answer = await api.get<{ cards?: unknown }>("/api/v3/tasks/cards/", { ids: id });
        const place = rowsOf(answer.cards)[0]?.project;
        const projectId = isRow(place) ? numberOf(place.projectId) : null;
        const [row] =
            projectId === null
                ? []
                : listOf(
                      await api.get<unknown>("/api/v2/task/getTask/", {
                          team_id: await teamOf(projectId),
                          project_id: String(projectId),
                          task_id: id,
                          attachments: "meta",
                      }),
                      "tasks"
                  );
        if (!row) throw new ApiError("not-found", 404, true);
        return row;
    }

    /** The tasks of a milestone, also the finished ones. */
    async function inMilestone(projectId: number, milestoneId: number): Promise<TaskRow[]> {
        const rows: TaskRow[] = [];
        for (let more = true; more && rows.length < PAGE * MOST_PAGES; ) {
            const found = await search("", { projectId, milestoneId, offset: rows.length });
            rows.push(...found.rows);
            more = found.more && found.rows.length > 0;
        }
        return rows;
    }

    /** What is under it. Nothing for someone who has the task but is not in its project. */
    async function childrenOf(task: TaskRow, projectId: number): Promise<TaskRow[]> {
        const notHere = (error: unknown): TaskRow[] => {
            if (isRefused(error)) return [];
            throw error;
        };
        const under = api
            .get<unknown>("/api/v2/task/childTasks/", {
                team_id: await teamOf(projectId),
                project_id: String(projectId),
                current_task_id: task.id,
            })
            .then((answer) => toRows(listOf(answer, "sub-tasks")), notHere);
        if (!task.isMilestone || task.milestoneId === null) return under;
        // The tasks of a milestone do not all hang under its row.
        const inIt = inMilestone(projectId, task.milestoneId).then(
            (rows) =>
                rows.filter(
                    (row) =>
                        !row.isMilestone &&
                        row.milestoneId === task.milestoneId &&
                        (row.parentId === null || row.parentId === task.id)
                ),
            notHere
        );
        const [direct, others] = await Promise.all([under, inIt]);
        const ids = new Set(direct.map((row) => row.id));
        return [...direct, ...others.filter((row) => !ids.has(row.id))];
    }

    /** Both sides of what blocks what. Only the unfinished ones count. */
    async function dependenciesOf(id: string) {
        const answer = await api.get<{ blockedBy?: unknown; blocking?: unknown } | null>(
            "/api/v2/task/dependency/",
            { task_id: id }
        );
        const edges: Record<string, number> = {};
        const side = (value: unknown): TaskRef[] =>
            rowsOf(value)
                .filter((row) => ACTIVE.includes(statusOf(row.effectiveStatus)))
                .flatMap((row) => {
                    const ref = toRef({ ...row, taskId: row.otherTaskId });
                    const edge = numberOf(row.dependencyId);
                    if (ref && edge !== null) edges[ref.id] = edge;
                    return ref ?? [];
                });
        return { blockedBy: side(answer?.blockedBy), blocking: side(answer?.blocking), edges };
    }

    async function comments(id: string): Promise<TaskComment[]> {
        const answer = await api.get<unknown>("/api/v2/task/comment/", { task_id: id });
        return listOf(answer, "comments").flatMap((row) => {
            const app = viaApp(row.via);
            return typeof row.commentId === "number"
                ? {
                      id: row.commentId,
                      by: { userId: text(row.senderId), name: text(row.senderName) },
                      body: Array.isArray(row.commentBody) ? row.commentBody : [],
                      at: timeOf(row.tsSent),
                      ...(app && { app }),
                      reactions: rowsOf(row.reactions).flatMap(({ id, emoji, sender }) =>
                          text(emoji) && isRow(sender)
                              ? {
                                    id: String(id),
                                    emoji: text(emoji),
                                    user: {
                                        userId: text(sender.userId),
                                        userName: text(sender.userName),
                                    },
                                }
                              : []
                      ),
                      messageId: text(row.messageId) || null,
                  }
                : [];
        });
    }

    /** A server without it says so; any other failure leaves it unknown, not the task unread. */
    async function asks(id: string): Promise<TaskAsks | undefined> {
        try {
            return readAsks(await api.get<unknown>("/api/v2/task/asks/by-task/", { task_id: id }));
        } catch (error) {
            return error instanceof ApiError && error.kind === "not-found" ? NO_ASKS : undefined;
        }
    }

    return {
        projects,
        /** The last list of them, without asking again. */
        known: () => known,
        comments,
        me: userId,

        /** The tags a task of this project can have. */
        async tags(projectId: number): Promise<Tag[]> {
            return toTags(
                await api.get<unknown>("/api/v2/project/tag/", {
                    team_id: await teamOf(projectId),
                    project_id: String(projectId),
                })
            );
        },

        /** Who a task can be given to, and who can be named on it. */
        people: (projectId: number) => projectPeople(api, projectId),

        /**
         * Safe to repeat. A milestone is changed the same way, by its task. Returns the change as it
         * was made, where that took what the server has into account.
         */
        async change(id: string, change: TaskChange): Promise<TaskChange> {
            const { tagsWas, collaboratorsWas, ...made } = change;
            if ((made.tags && tagsWas) || (made.collaborators && collaboratorsWas)) {
                const now = await stored(id);
                if (made.tags && tagsWas) {
                    made.tags = merged(toTags(now.tags), tagsWas, made.tags, (tag) => tag.name);
                }
                if (made.collaborators && collaboratorsWas) {
                    made.collaborators = merged(
                        peopleOf(now.collaborators),
                        collaboratorsWas,
                        made.collaborators,
                        (one) => one.userId
                    );
                }
            }
            const { title, tags, status, priority, effort, assignee, due, ...more } = made;
            await api.put("/api/v2/task/", {
                task_id: Number(id),
                ...(title !== undefined && { title }),
                ...(tags && {
                    tags: tags.map((tag) => ({
                        tagName: tag.name,
                        tagColor: tag.color,
                        tagTextColor: tag.textColor,
                    })),
                }),
                ...(status && {
                    status: status.status,
                    ...(status.customStatus !== null && { custom_status: status.customStatus }),
                }),
                ...(priority !== undefined && { priority }),
                ...(effort !== undefined && { effort_level: effort }),
                ...(assignee && { assignee: assignee.userId }),
                ...(due !== undefined && { due_date: due }),
                ...(more.start !== undefined && { start_date: more.start }),
                ...(more.collaborators && {
                    collaborators: more.collaborators.map(({ userId }) => userId),
                }),
            });
            return made;
        },

        /** All who work on a milestone. */
        async milestoneAssignees(milestoneId: number): Promise<Person[]> {
            const answer = await api.get<{ milestone?: unknown } | null>(
                `/api/v2/milestone/${milestoneId}/`
            );
            const made = answer?.milestone;
            if (!isRow(made)) throw new ApiError("server");
            return rowsOf(made.assignees).flatMap(({ userId, username }) =>
                text(userId) ? { userId: text(userId), name: text(username) } : []
            );
        },

        /** One person on or off a milestone. The others stay, whoever else changes them. */
        async setMilestoneAssignee(milestoneId: number, userId: string, on: boolean) {
            const path = `/api/v2/milestone/${milestoneId}/assignees/`;
            if (on) await api.post(path, { user_id: userId });
            else await api.delete(`${path}${userId}/`);
        },

        /** A new task under this one. The server makes one task for one `correlationId`. */
        async addSubTask(parent: string, projectId: number, title: string, correlationId: string) {
            await api.post("/api/v2/task/", {
                correlation_id: correlationId,
                team: await teamOf(projectId),
                project: projectId,
                assignee: null,
                reporter: userId,
                title,
                priority: null,
                effort_level: null,
                status: "Open",
                content: [{ type: "paragraph", content: [] }],
                due_date: null,
                links: null,
                tags: [],
                parent_task_id: Number(parent),
                is_init_task: false,
            });
        },

        async plan(projectId: number): Promise<ProjectPlan> {
            const query = { project_id: String(projectId) };
            const [milestones, sprints] = await Promise.all([
                api.get<{ milestones?: unknown } | null>("/api/v2/milestone/list/", {
                    ...query,
                    without: "description",
                }),
                api.get<{ sprints?: unknown } | null>("/api/v2/sprint/list/", query),
            ]);
            return {
                milestones: rowsOf(milestones?.milestones).flatMap((row) => {
                    const id = numberOf(row.milestoneId);
                    const taskId = idOf(row.taskId);
                    if (id === null || !taskId) return [];
                    return {
                        id,
                        taskId,
                        title: text(row.title),
                        status: statusOf(row.status),
                        customStatus: numberOf(row.customStatusId),
                        due: dayIn(row.dueDate),
                        sprintId: numberOf(row.sprintId),
                        total: numberOf(row.tasksTotal) ?? 0,
                        closed: numberOf(row.tasksClosed) ?? 0,
                    };
                }),
                sprints: rowsOf(sprints?.sprints).flatMap((row) => {
                    const id = numberOf(row.sprintId);
                    const [start, end] = [dayIn(row.startDate), dayIn(row.endDate)];
                    if (id === null || !start || !end) return [];
                    const archived = text(row.status).toLowerCase() === "archived";
                    return { id, name: text(row.name), start, end, archived };
                }),
            };
        },

        /** Not safe to repeat. Returns the id of the milestone's own task. */
        async createMilestone(projectId: number, fields: NewMilestone): Promise<string> {
            const answer = await api.post<{ milestone?: unknown } | null>("/api/v2/milestone/", {
                project_id: projectId,
                title: fields.title,
                due_date: fields.due,
                sprint_id: fields.sprintId,
            });
            const made = answer?.milestone;
            return (isRow(made) && idOf(made.taskId)) || "";
        },

        /** The fields the project added, in its order. */
        async customFields(projectId: number): Promise<CustomField[]> {
            const answer = await api.get<{ fields?: unknown } | null>(
                "/api/v2/project/custom-fields/",
                { project_id: String(projectId) }
            );
            return rowsOf(answer?.fields).flatMap((row) => {
                const id = numberOf(row.fieldId);
                const type = text(row.fieldType) as CustomField["type"];
                if (id === null || !["tag", "text", "date", "member"].includes(type)) return [];
                const options = rowsOf(row.options).flatMap((one) =>
                    text(one.id)
                        ? {
                              id: text(one.id),
                              label: text(one.label),
                              color: text(one.color),
                              textColor: text(one.textColor),
                          }
                        : []
                );
                return { id, name: text(row.fieldName), type, options };
            });
        },

        /**
         * One field. The server takes the whole map, so it is read just before, and only this one
         * is changed in it.
         */
        async setValue(id: string, fieldId: number, change: FieldChange) {
            const now = (await stored(id)).customFieldValues;
            const values = { ...(isRow(now) ? now : {}) } as FieldValues;
            let next: string | string[] | null;
            if ("value" in change) next = change.value;
            else {
                const held = values[fieldId];
                const kept = (Array.isArray(held) ? held : []).filter(
                    (one) => !change.remove.includes(one)
                );
                next = [...kept, ...change.add.filter((one) => !kept.includes(one))];
            }
            if (next?.length) values[fieldId] = next;
            else delete values[fieldId];
            await api.put("/api/v2/task/", { task_id: Number(id), custom_field_values: values });
        },

        /** It can be brought back on the website. */
        async remove(id: string) {
            await api.put("/api/v2/task/", { task_id: Number(id), status: "Deleted" });
        },

        /** Whether this person muted the notifications of the task. */
        async muted(id: string): Promise<boolean> {
            const now = await api.get<{ muted_targets?: unknown }>(PREFERENCES);
            return rowsOf(now?.muted_targets).some(
                (one) => one.target_type === "task" && String(one.target_id) === id
            );
        },

        async mute(id: string, on: boolean, label: string) {
            const now = await api.get<{ muted_targets?: unknown }>(PREFERENCES);
            // Never written over when it cannot be understood.
            if (!Array.isArray(now?.muted_targets)) throw new ApiError("server");
            const others = (now.muted_targets as Raw[]).filter(
                (one) => !(one?.target_type === "task" && String(one.target_id) === id)
            );
            const mine = { target_type: "task", target_id: id, label };
            await api.put(PREFERENCES, { muted_targets: on ? [...others, mine] : others });
        },

        /** When this person asked to be reminded of the task. Theirs only. */
        async reminder(id: string): Promise<number | null> {
            const answer = await api.get<{ reminders?: unknown } | null>(
                "/api/v2/task/reminders/"
            );
            const mine = rowsOf(answer?.reminders).find((one) => String(one.taskId) === id);
            return mine ? timeOf(mine.remindAt) : null;
        },

        /** One for each task: a new time takes the place of the old. */
        async remind(id: string, at: number) {
            await api.post(`/api/v2/task/${id}/reminder/`, {
                remindAt: new Date(at).toISOString(),
            });
        },

        async cancelReminder(id: string) {
            await api.delete(`/api/v2/task/${id}/reminder/`);
        },

        /** The task's repeat as the server has it now, and whether this person may set one. */
        async repeat(id: string): Promise<RepeatAnswer> {
            return repeatAnswer(await api.get<Raw | null>(`/api/v2/task/${id}/repeat/`));
        },

        /** Starts one, or takes the place of its whole rule. A paused one stays paused. */
        async setRepeat(id: string, rule: RepeatRule) {
            await api.put(`/api/v2/task/${id}/repeat/`, ruleBody(rule));
        },

        async pauseRepeat(id: string, paused: boolean) {
            await api.patch(`/api/v2/task/${id}/repeat/`, { paused });
        },

        /** Its tasks stay. */
        async stopRepeat(id: string) {
            await api.delete(`/api/v2/task/${id}/repeat/`);
        },

        /** The task's own note, the first one that is no page under another. */
        async note(id: string, projectId: number): Promise<string | null> {
            const rows = rowsOf(
                await api.get<unknown>("/api/v2/note/task/", {
                    team_id: await teamOf(projectId),
                    project_id: String(projectId),
                    task_id: id,
                })
            );
            const note = rows.find((row) => !row.parentNoteId) ?? rows[0];
            const noteId = numberOf(note?.noteId);
            return noteId === null ? null : String(noteId);
        },

        /**
         * The task's note, made where there is none. The server makes one for every request, so
         * it is asked first: somebody may have made one, or an answer may have been lost.
         */
        async addNote(id: string, projectId: number, title: string): Promise<string> {
            const known = await this.note(id, projectId);
            if (known !== null) return known;
            const made = await api.post<{ noteId?: unknown } | null>("/api/v2/note/task/", {
                team_id: await teamOf(projectId),
                user_id: userId,
                parent_note_id: null,
                project_id: projectId,
                task_id: Number(id),
                // The server takes no longer one.
                title: Array.from(title).slice(0, 255).join(""),
                body: [paragraph("")],
            });
            const noteId = numberOf(made?.noteId);
            if (noteId === null) throw new ApiError("server");
            return String(noteId);
        },

        async history(id: string, projectId: number): Promise<Change[]> {
            const answer = await api.get<unknown>("/api/v2/task/activity/", {
                team_id: await teamOf(projectId),
                task_id: id,
                limit: "100",
            });
            return rowsOf(answer).flatMap((row) => {
                const changeId = numberOf(row.activityId);
                if (changeId === null) return [];
                const more = isRow(row.metadata) ? row.metadata : {};
                // An id would say nothing: a name, where the server sends one.
                const action = text(row.actionType);
                const plain = /^(title|status|priority|effort|due_date|start_date)_changed$/;
                return {
                    id: changeId,
                    action,
                    value: text(more.newLabel) || (plain.test(action) ? text(row.newValue) : ""),
                    by: isRow(row.actor) ? text(row.actor.userName) : "",
                    at: timeOf(row.tsCreatedAt),
                };
            });
        },

        /** The server takes all links at once: they are read just before. */
        async addLink(id: string, url: string) {
            const links = rowsOf((await stored(id)).links);
            if (links.some((one) => one.url === url)) return;
            await api.put("/api/v2/task/", {
                task_id: Number(id),
                links: [...links, { url, title: "" }],
            });
        },

        async removeLink(id: string, url: string) {
            const links = rowsOf((await stored(id)).links);
            if (!links.some((one) => one.url === url)) return;
            await api.put("/api/v2/task/", {
                task_id: Number(id),
                links: links.filter((one) => one.url !== url),
            });
        },

        async removeFile(id: string, fileId: number) {
            await api.delete("/api/v2/task/attachment/", {
                task: id,
                attachment_id: String(fileId),
            });
        },

        /** Where a task hangs. Null takes it out. */
        async move(id: string, to: { parent: string | null } | { milestone: number | null }) {
            await api.put("/api/v2/task/", {
                task_id: Number(id),
                ...("parent" in to
                    ? { parent_task_id: to.parent === null ? null : Number(to.parent) }
                    : { milestone: to.milestone }),
            });
        },

        /** `blocker` has to be done before `blocked`. */
        async block(blocker: string, blocked: string) {
            await api.post("/api/v2/task/dependency/", {
                blocker_task_id: Number(blocker),
                blocked_task_id: Number(blocked),
            });
        },

        async unblock(edge: number) {
            await api.delete(`/api/v2/task/dependency/${edge}/`).catch((error: unknown) => {
                if (!(error instanceof ApiError && error.kind === "not-found")) throw error;
            });
        },

        /**
         * Without a `correlationId` not safe to repeat: every call is one more comment. With one,
         * the same call again adds nothing.
         */
        async comment(id: string, body: unknown[], correlationId?: string) {
            await api.post("/api/v2/task/comment/", {
                task_id: Number(id),
                comment_body: body,
                ...(correlationId && { correlation_id: correlationId }),
            });
        },

        /** Adds the person's own reaction to a comment, or takes it back. Safe to repeat. */
        async react(id: string, commentId: number, emoji: string, on: boolean) {
            const path = "/api/v2/task/comment/reaction/";
            if (on) {
                await api.post(path, {
                    task_id: Number(id),
                    comment_id: commentId,
                    reaction_emoji: emoji,
                });
                return;
            }
            // The server takes only the caller's own. It asks for the other two all the same.
            await api
                .delete(path, {
                    team_id: teamId,
                    sender_id: userId,
                    task_id: id,
                    comment_id: String(commentId),
                    reaction_emoji: emoji,
                })
                .catch((error: unknown) => {
                    // It is not there, which is what was wanted.
                    if (!(error instanceof ApiError && error.kind === "not-found")) throw error;
                });
        },

        /** New words for one of the person's own comments. */
        async editComment(id: string, commentId: number, body: unknown[]) {
            await api.put("/api/v2/task/comment/", {
                task_id: Number(id),
                comment_id: commentId,
                comment_body: body,
            });
        },

        /** Mark done, Cancel or Ask again, on the person's own ask. */
        async askAct(id: string, askId: number, action: AskAction) {
            await api.post("/api/v2/task/asks/act/", {
                task_id: Number(id),
                ask_id: askId,
                action,
            });
        },

        /** Takes one of the person's own comments away. Safe to repeat. */
        async deleteComment(id: string, commentId: number) {
            await api
                .delete("/api/v2/task/comment/", { task_id: id, comment_id: String(commentId) })
                .catch((error: unknown) => {
                    if (!(error instanceof ApiError && error.kind === "not-found")) throw error;
                });
        },

        /** The person's own unfinished tasks, of all their projects. */
        async mine(): Promise<TaskRow[]> {
            const [answer, names] = await Promise.all([
                api.get<unknown>("/api/v2/task/getMyAssignedTasks/", {
                    team_id: teamId,
                    statuses: ACTIVE.join(","),
                }),
                projects(),
            ]);
            const name = new Map(names.map((project) => [project.id, project.name]));
            // An older server does not know `statuses` and answers with all of them.
            return toRows(listOf(answer, "tasks"))
                .filter(isActive)
                .map((row) => ({ ...row, projectName: name.get(row.projectId ?? -1) ?? "" }));
        },

        async project(id: number, before?: ProjectPage): Promise<ProjectPage> {
            const [list, names, project] = await Promise.all([
                allRows(id, before),
                statuses(id),
                projectOf(id),
            ]);
            return { ...list, statuses: names, name: project?.name ?? "" };
        },

        /** One task or milestone, found by its id alone: a link has nothing else. */
        async task(id: string): Promise<TaskPage> {
            const [{ cards }, talk, asked] = await Promise.all([
                api.get<{ cards?: unknown }>("/api/v3/tasks/cards/", { ids: id }),
                comments(id),
                asks(id),
            ]);
            const card = rowsOf(cards)[0];
            if (!card) throw new ApiError("not-found", 404, true);
            const place = isRow(card.project) ? card.project : null;
            const projectId = numberOf(place?.projectId);
            const [whole] =
                projectId === null
                    ? []
                    : listOf(
                          await api
                              .get<unknown>("/api/v2/task/getTask/", {
                                  team_id: await teamOf(projectId),
                                  project_id: String(projectId),
                                  task_id: id,
                                  attachments: "meta",
                              })
                              .catch((error: unknown) => {
                                  // A task of another team of this person: its card has to do.
                                  if (isRefused(error)) return [];
                                  throw error;
                              }),
                          "tasks"
                      );
            // The card leads: a milestone's own values are only there.
            const row = toRow({
                ...whole,
                ...card,
                id,
                isMilestone: card.kind === "milestone",
                parentTaskId: whole?.parentTaskId,
                milestoneId: whole?.milestoneId ?? card.milestoneId,
            })!;
            const [children, names, dependencies] = await Promise.all([
                projectId === null ? [] : childrenOf(row, projectId),
                projectId === null ? [] : statuses(projectId),
                dependenciesOf(id),
            ]);
            const assignees = rowsOf(card.assignees).map((one) => text(one.userName));
            const progress = isRow(card.progress) ? card.progress : null;
            return {
                task: {
                    ...row,
                    effort: named(card.effortLevel ?? whole?.effortLevel, "level") || null,
                    // Left out when they are not known: none must not be written over them.
                    // Not from the row: the page holds all of it, and only `getTask` says it.
                    repeat: whole?.repeat === undefined ? undefined : toRepeat(whole.repeat),
                    ...(whole && {
                        tags: toTags(whole.tags),
                        thread:
                            isId(whole.chatId) && isId(whole.threadId)
                                ? {
                                      chatId: String(whole.chatId),
                                      threadId: String(whole.threadId),
                                  }
                                : null,
                        values: (isRow(whole.customFieldValues)
                            ? whole.customFieldValues
                            : {}) as FieldValues,
                        start: /^\d{4}-\d{2}-\d{2}/.exec(text(whole.startDate))?.[0] ?? null,
                        collaborators: peopleOf(whole.collaborators),
                    }),
                    assignees,
                    assigneePeople: peopleOf(card.assignees),
                    moreAssignees: Math.max(
                        0,
                        (numberOf(card.assigneeCount) ?? 0) - assignees.length
                    ),
                    // Without its project only the start of it is known.
                    body: Array.isArray(whole?.body)
                        ? whole.body
                        : [{ type: "paragraph", content: text(card.excerpt) }],
                    milestone: toRef(card.milestone),
                    parent: toRef(card.parent),
                    ...dependencies,
                    links: rowsOf(whole?.links).flatMap(({ url, title }) =>
                        text(url) ? { url: text(url), title: text(title) } : []
                    ),
                    files: rowsOf(whole?.attachments).flatMap((file) =>
                        text(file.file_url)
                            ? {
                                  id: numberOf(file.attachment_id) ?? undefined,
                                  url: text(file.file_url),
                                  name: text(file.name),
                                  kind: kindOf(file),
                              }
                            : []
                    ),
                },
                children: children.filter((child) => child.status !== "Deleted"),
                done: {
                    closed:
                        numberOf(progress?.closed) ??
                        children.filter((child) => child.status === "Closed").length,
                    total:
                        numberOf(progress?.total) ??
                        children.filter((child) => child.status !== "Deleted").length,
                },
                comments: talk,
                ...(asked && { asks: asked }),
                statuses: names,
            };
        },

        /** Any task by its title or id, also a finished one, in one project or all of them. */
        search,
    };
}

export interface SearchOptions {
    projectId?: number;
    statuses?: readonly Status[];
    assigneeId?: string;
    milestoneId?: number;
    offset?: number;
}

export type TaskServer = ReturnType<typeof createTaskServer>;
