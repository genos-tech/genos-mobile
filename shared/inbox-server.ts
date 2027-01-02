/**
 * What the inbox asks of the server. It is made of three lists, as on the web: the questions AI
 * agents asked the person, the inbox items (requests, reminders, notices), and the activity feed
 * (mentions, replies, comments). Only what a row shows or needs to be opened is kept.
 */
import { type Api, ApiError } from "./api";
import { bodyOf } from "./body";
import { shownName } from "./file-kind";
import type { Message } from "./messages";
import { appFamily, VIA_APP_NAMES } from "./via-app";

type Row = Record<string, unknown>;

export interface Who {
    userId: string;
    name: string;
}

interface Base {
    /** The same thing has the same key, however it arrives. */
    key: string;
    at: number;
}

/** A question on a task that this person decides. */
export interface Question extends Base {
    kind: "question";
    taskId: string;
    commentId: number;
    displayId: string;
    title: string;
    text: string;
    options: string[];
    recommendation: string;
    /** The option the recommendation names, as the server read it. Null when it is not sure. */
    recommendedOption: string | null;
    /** A day, such as "2026-03-04". */
    due: string | null;
    /** Whose AI app asks: often this person's own. */
    askedBy: Who | null;
    /** The name of that app, when the server says which it is. */
    app?: string | null;
}

export interface Item extends Base {
    kind: "item";
    id: number;
    type: number;
    read: boolean;
    /** "approved" or "rejected" once a request is answered. */
    status: string;
    sender: Who | null;
    body: unknown;
    optionals: Row;
}

export interface Feed extends Base {
    kind: "feed";
    id: string;
    type: number;
    /** Where it happened when that is no chat: a task, a kind of note, an AI app. */
    surface: number | null;
    chatId: string | null;
    actor: Who | null;
    message: FeedMessage | null;
    meta: Row;
    read: boolean;
}

export interface FeedMessage {
    id: string;
    /** The message its thread hangs from, for a reply. */
    rootId: string | null;
    taskId: string | null;
    displayId: string;
    commentId: string | null;
    body: unknown[];
    text: string;
}

export type Entry = Question | Item | Feed;

export const ItemType = {
    notice: 0,
    team: 1,
    project: 2,
    group: 3,
    note: 4,
    ownership: 5,
    digest: 6,
    connection: 7,
    share: 8,
    reminder: 9,
    report: 10,
    /** Somebody reported something, and the reader may answer it. */
    contentReport: 11,
} as const;

export const FeedType = { reply: 1, reaction: 2, mention: 3, assigned: 4, message: 5, app: 6 };

export const Surface = { task: 5, personalNote: 6, taskNote: 7, chatNote: 8, app: 10 };

const REQUESTS: number[] = [
    ItemType.team,
    ItemType.project,
    ItemType.group,
    ItemType.note,
    ItemType.ownership,
    ItemType.connection,
    ItemType.share,
    ItemType.contentReport,
];

/** The join requests and a note's: the app tells whoever asked. */
const TOLD_BY_APP: number[] = [ItemType.team, ItemType.project, ItemType.group, ItemType.note];

/** Answered at a route of their own, where the server does all that follows. */
const OWN_ROUTE: Record<
    number,
    (item: Item, accept: boolean) => [path: string, body: Row] | null
> = {
    [ItemType.ownership]: ({ id }, accept) => [
        "/api/v2/team/ownership-claim/respond/",
        { item_id: id, decision: accept ? "approve" : "reject" },
    ],
    [ItemType.connection]: ({ optionals }, accept) =>
        idOf(optionals.connection_id)
            ? [
                  "/api/v2/team/connection/respond/",
                  { connection_id: optionals.connection_id, accept },
              ]
            : null,
    [ItemType.share]: ({ optionals }, accept) =>
        idOf(optionals.grant_id)
            ? ["/api/v2/team/share/respond/", { grant_id: optionals.grant_id, accept }]
            : null,
};

/** Whether this request is answered at its own route. */
export const hasOwnRoute = (item: Item): boolean => !!OWN_ROUTE[item.type]?.(item, true);

/** About what a plan costs, which has no place in this app. The web shows it. */
const TRIAL_NOTICE = "core_trial_notice";
const isHidden = (row: Row): boolean =>
    isRow(row.itemOptionals) && row.itemOptionals.kind === TRIAL_NOTICE;

/** Rows the app does not show, by id: those still unread on the server, and the others. */
export interface Hidden {
    unread: number[];
    seen: number[];
}

/** Somebody waits for an answer, unlike everything else. */
export const isRequest = (entry: Entry): entry is Question | Item =>
    entry.kind === "question" || (entry.kind === "item" && REQUESTS.includes(entry.type));

/** Without the id its route needs, a request is left to the website. */
export const canAnswer = (entry: Entry): entry is Item =>
    entry.kind === "item" && (TOLD_BY_APP.includes(entry.type) || hasOwnRoute(entry));

const isRow = (value: unknown): value is Row =>
    !!value && typeof value === "object" && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const time = (value: unknown): number => Date.parse(text(value)) || 0;
const idOf = (value: unknown): string | null =>
    typeof value === "number" || (typeof value === "string" && value) ? String(value) : null;

const who = (value: unknown): Who | null =>
    isRow(value) && idOf(value.userId)
        ? { userId: String(value.userId), name: text(value.userName) }
        : null;

/** The app of an `asked_via`. What a key is called is not the name of an app. */
function appName(via: unknown): string | null {
    if (!isRow(via)) return null;
    const family = appFamily(via.app);
    if (family) return VIA_APP_NAMES[family];
    // The app chose it, so it is cleaned as a file's name is.
    return shownName(text(via.client_name)) || null;
}

/** The first blocks are enough for the two lines a row has. */
const FIRST_BLOCKS = 12;

export function toQuestion(row: Row): Question | null {
    const taskId = idOf(row.task_id);
    if (!taskId || typeof row.comment_id !== "number") return null;
    return {
        kind: "question",
        key: `question:${row.comment_id}`,
        at: time(row.asked_at),
        taskId,
        commentId: row.comment_id,
        displayId: text(row.display_id),
        title: text(row.task_title),
        text: text(row.question),
        options: Array.isArray(row.options)
            ? row.options.filter((option): option is string => !!text(option))
            : [],
        recommendation: text(row.recommendation),
        recommendedOption: text(row.recommended_option) || null,
        due: text(row.due_date).slice(0, 10) || null,
        askedBy: isRow(row.asked_by)
            ? who({ userId: row.asked_by.id, userName: row.asked_by.name })
            : null,
        app: appName(row.asked_via),
    };
}

export function toItem(row: Row): Item | null {
    if (typeof row.itemId !== "number") return null;
    if (isHidden(row)) return null;
    const optionals = isRow(row.itemOptionals) ? row.itemOptionals : {};
    const body = row.itemBody;
    return {
        kind: "item",
        key: `item:${row.itemId}`,
        at: time(row.tsSent),
        id: row.itemId,
        type: Number(row.itemType) || 0,
        read: row.isRead === true,
        status: text(row.requestStatus),
        sender: who(row.sender),
        body: Array.isArray(body)
            ? body.slice(0, FIRST_BLOCKS)
            : isRow(body)
              ? {
                    title: text(body.title),
                    text: text(body.text),
                    // A report's parts, which its own screen reads.
                    ...(Array.isArray(body.sections) && { sections: body.sections }),
                }
              : null,
        optionals,
    };
}

export function toFeed(row: Row): Feed | null {
    if (!text(row.id)) return null;
    const type = Number(row.activityType) || 0;
    // A plain message in a chat is news of the chat list, which has a count of its own.
    if (type === FeedType.message) return null;
    const message = isRow(row.message) ? row.message : null;
    const metadata = message && isRow(message.metadata) ? message.metadata : {};
    return {
        kind: "feed",
        key: `feed:${text(row.id)}`,
        at: time(row.tsCreated),
        id: text(row.id),
        type,
        surface: typeof row.surfaceType === "number" ? row.surfaceType : null,
        chatId: idOf(row.channelId),
        actor: who(row.actor),
        message: message && {
            id: text(message.id),
            rootId: message.isThreadReply
                ? idOf(message.threadRootId) || idOf(message.parentId)
                : null,
            taskId: idOf(message.taskId),
            displayId: text(message.displayId),
            commentId: idOf(metadata.taskCommentId),
            // Nothing of a deleted message is kept.
            body: message.deletedAt
                ? []
                : bodyOf(message as unknown as Message).slice(0, FIRST_BLOCKS),
            text: message.deletedAt ? "" : text(message.bodyText).slice(0, 500),
        },
        // The task's title comes beside `meta` (MIP-4365), and is kept with it.
        meta: {
            ...(isRow(row.meta) ? row.meta : {}),
            ...(text(row.taskTitle) && { taskTitle: text(row.taskTitle) }),
        },
        read: row.isRead === true,
    };
}

const all = <T>(rows: unknown, read: (row: Row) => T | null): T[] =>
    rowsOf(rows)
        .map(read)
        .filter((entry): entry is Awaited<T> & T => entry !== null);

/** Where a question stands when the server did not take an answer. */
export type Outcome =
    | { is: "open" }
    | { is: "answered"; answer: string; by: string }
    /** Its task was closed, or the question is gone. */
    | { is: "closed" };

/** What the person who asked is told. The same words as the web sends, so it is said once. */
export interface Notice {
    receiver: string;
    body: unknown[];
    optionals?: Row;
}

export interface Answered {
    /** False when it had this answer before. */
    now: boolean;
    /** What the app still has to tell; null when the server has told it, or nobody is to be. */
    notice: Notice | null;
}

const paragraph = (content: unknown[]) => ({
    type: "paragraph",
    props: { textColor: "default", textAlignment: "left", backgroundColor: "default" },
    content,
    children: [],
});
const words = (value: string, styles: Row = {}) => ({ text: value, type: "text", styles });
const noticeBody = (...content: unknown[]) => [paragraph(content), paragraph([])];
const strong = { bold: true, textColor: "pink" };

type Approval = {
    path: string;
    said: string;
    name: string;
    keep: (answer: Row) => Row | undefined;
};

/** One for each kind of request the app answers. */
const APPROVE: Record<number, Approval> = {
    [ItemType.team]: {
        path: "/api/v2/team/join/fromInbox/",
        said: "Request has been approved to join the team: ",
        name: "teamName",
        keep: (answer) => ({ team_name: answer.teamName }),
    },
    [ItemType.project]: {
        path: "/api/v2/project/join/fromInbox/",
        said: "Request has been approved to join the project: ",
        name: "projectName",
        keep: (answer) => ({ project_id: answer.project, project_name: answer.projectName }),
    },
    [ItemType.group]: {
        path: "/api/v2/gm/join/fromInbox/",
        said: "Request has been approved to join the GM: ",
        name: "gmName",
        keep: (answer) => ({ gm_id: answer.gmId, gm_name: answer.gmName }),
    },
    [ItemType.note]: {
        path: "/api/v2/note/role/fromInbox/",
        said: "Your request was approved — you can now view the note: ",
        name: "noteTitle",
        keep: () => undefined,
    },
};

const REJECTED: Record<number, string> = {
    [ItemType.team]: "Request has been rejected to join the team.",
    [ItemType.project]: "Request has been rejected to join the project.",
    [ItemType.group]: "Request has been rejected to join the GM.",
    [ItemType.note]: "Your request to access the note has been declined.",
};

function approvalNotice(item: Item, answer: Row): Notice | null {
    const kind = APPROVE[item.type]!;
    const receiver = idOf(answer.attendee);
    if (!receiver) return null;
    const optionals = kind.keep(answer);
    const name = text(answer[kind.name]) || "Untitled note";
    return {
        receiver,
        body: noticeBody(words(kind.said), words(name, strong)),
        ...(optionals && { optionals }),
    };
}

/** genos-api says it in its reply to an answer, when it wrote the requester's notice itself. */
const told = (answer: Row | null | undefined): boolean => answer?.noticeSent === true;

/** One of the two lists that only send what changed. */
export interface Change<T> {
    rows: T[];
    gone: string[];
    /** Asked for next time. */
    since: string;
    /** Everything there is, so what is not in it is gone. */
    whole: boolean;
}

/** Every page of the feed has 200 rows of the last 30 days; this is only a guard. */
const MOST_PAGES = 50;

export function createInboxServer(api: Api, teamId: string) {
    /** All pages. The time of the first one counts: later changes come next time. */
    async function pages(
        path: string,
        query: Record<string, string | undefined>
    ): Promise<{ first: Row; rest: Row[] }> {
        const answers: Row[] = [];
        let cursor: string | undefined;
        do {
            const answer = await api.get<unknown>(path, { ...query, cursor });
            if (!isRow(answer)) throw new ApiError("server");
            answers.push(answer);
            cursor = answer.has_more ? (idOf(answer.next_cursor) ?? undefined) : undefined;
        } while (cursor && answers.length < MOST_PAGES);
        const [first, ...rest] = answers as [Row, ...Row[]];
        if (!text(first.server_time)) throw new ApiError("server");
        return { first, rest };
    }

    async function questionLists() {
        const answer = await api.get<unknown>("/api/v2/task/questions/open/", {
            team_id: teamId,
            include_answered: "1",
        });
        if (!isRow(answer) || !Array.isArray(answer.questions)) throw new ApiError("server");
        return { open: answer.questions, answered: rowsOf(answer.answered) };
    }

    async function items(since?: string): Promise<Change<Item> & { hidden: Hidden }> {
        const { first, rest } = await pages("/api/v2/inbox/", {
            team_id: teamId,
            limit: "200",
            since,
        });
        if (since && first.force_full_reload) return items();
        const rows = [first, ...rest].flatMap(({ data }) => {
            if (!isRow(data) || !Array.isArray(data.items)) throw new ApiError("server");
            return rowsOf(data.items);
        });
        const deleted = (row: Row) => row.isDeleted === true;
        const unread = (row: Row) => !deleted(row) && row.isRead !== true;
        const idsOf = (some: Row[]) =>
            some.flatMap((row) => (typeof row.itemId === "number" ? row.itemId : []));
        const hidden = rows.filter(isHidden);
        return {
            rows: all(
                rows.filter((row) => !deleted(row)),
                toItem
            ),
            gone: rows.filter(deleted).map((row) => `item:${row.itemId}`),
            since: text(first.server_time),
            whole: !since,
            hidden: {
                unread: idsOf(hidden.filter(unread)),
                seen: idsOf(hidden.filter((row) => !unread(row))),
            },
        };
    }

    /** A repeat is refused, and the list then says how the request stands. */
    async function answerAtItsRoute(item: Item, accept: boolean): Promise<Answered> {
        const [path, body] = OWN_ROUTE[item.type]!(item, accept)!;
        await api.post<unknown>(path, body);
        return { now: true, notice: null };
    }

    return {
        questions: async (): Promise<Question[]> => all((await questionLists()).open, toQuestion),

        items,

        /** `ids` and `unread` say what the whole feed holds now; null when it is too long. */
        async feed(
            since?: string
        ): Promise<Change<Feed> & { ids: string[] | null; unread: string[] | null }> {
            const { first, rest } = await pages("/api/v3/activities/", {
                team_id: teamId,
                read_state: "1",
                since,
            });
            const keys = (value: unknown) =>
                Array.isArray(value) ? value.map((id) => `feed:${String(id)}`) : null;
            return {
                rows: [first, ...rest].flatMap(({ activities }) => {
                    if (!Array.isArray(activities)) throw new ApiError("server");
                    return all(activities, toFeed);
                }),
                gone: keys(first.tombstones) ?? [],
                since: text(first.server_time),
                whole: !since,
                ids: keys(first.ids),
                unread: keys(first.unread_ids),
            };
        },

        markItem: (item: Item, read: boolean) =>
            api.put<unknown>("/api/v2/inbox/", {
                team_id: teamId,
                item_id: item.id,
                is_read: read,
            }),

        /** Every activity of the inbox's own list up to this one. Requests are never touched. */
        markItemsRead: (upTo: number) =>
            api.post<unknown>("/api/v2/inbox/mark-read/", {
                team_id: teamId,
                scope: "activities",
                up_to_item_id: upTo,
            }),

        markFeed: (ids: string[]) =>
            api.put<unknown>("/api/v3/activities/read-batch/", { activity_ids: ids }),

        unmarkFeed: (id: string) =>
            api.put<unknown>(`/api/v3/activities/${id}/read/`, { is_read: false }),

        /** The server takes one answer to a question, so a repeat changes nothing. */
        answer: (question: Question, answer: { choice?: string; text?: string }) =>
            api.post<unknown>("/api/v2/task/questions/answer/", {
                team_id: teamId,
                task_id: Number(question.taskId),
                comment_id: question.commentId,
                ...(answer.choice === undefined
                    ? { answer_text: answer.text }
                    : { choice: answer.choice }),
                answered_where: "Genos",
            }),

        async outcome({ commentId }: Question): Promise<Outcome> {
            const { open, answered } = await questionLists();
            const same = (row: Row) => row.comment_id === commentId;
            const answer = answered.find(same)?.answer;
            if (isRow(answer)) {
                return {
                    is: "answered",
                    answer: text(answer.choice) || text(answer.text),
                    by: text(answer.by),
                };
            }
            return { is: rowsOf(open).some(same) ? "open" : "closed" };
        },

        /** Also a repeat is fine: the server then says that it had this answer before. */
        async approve(item: Item): Promise<Answered> {
            if (hasOwnRoute(item)) return answerAtItsRoute(item, true);
            const answer = await api.post<Row>(APPROVE[item.type]!.path, {
                team_id: teamId,
                item_id: item.id,
            });
            return {
                now: answer?.answeredNow !== false,
                notice: told(answer) ? null : approvalNotice(item, answer ?? {}),
            };
        },

        /** For an approval whose answer was lost: the request says the same. */
        approvalNotice: (item: Item): Notice | null => {
            if (!TOLD_BY_APP.includes(item.type)) return null;
            const { optionals } = item;
            return approvalNotice(item, {
                attendee: item.sender?.userId,
                teamName: optionals.team_name,
                project: optionals.project_id,
                projectName: optionals.project_name,
                gmId: optionals.gm_id,
                gmName: optionals.gm_name,
                noteTitle: optionals.note_title,
            });
        },

        async reject(item: Item): Promise<Answered> {
            if (hasOwnRoute(item)) return answerAtItsRoute(item, false);
            const answer = await api.put<Row>("/api/v2/inbox/", {
                team_id: teamId,
                item_id: item.id,
                is_read: true,
                request_status: "rejected",
            });
            const receiver = item.sender?.userId ?? idOf(answer?.senderId);
            return {
                now: answer?.answeredNow !== false,
                notice:
                    receiver && !told(answer)
                        ? {
                              receiver,
                              body: noticeBody(words(REJECTED[item.type]!, { textColor: "red" })),
                          }
                        : null,
            };
        },

        /** The server keeps one notice of the same words, so a repeat is not told twice. */
        tell: (notice: Notice) =>
            api.post<unknown>("/api/v2/inbox/", {
                team_id: teamId,
                receiver_id: notice.receiver,
                item_body: notice.body,
                item_type: 0,
                ...(notice.optionals && { item_optionals: notice.optionals }),
            }),
    };
}

export type InboxServer = ReturnType<typeof createInboxServer>;
