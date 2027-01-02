/** What the rows of the inbox say, and what they open. */
import { aiAppPath, aiAppSentence, type AiAppWords } from "./ai-app-notice";
import { contentText, previewOf } from "./body";
import type { RowWords } from "./chat-row";
import { clip, format } from "./format";
import {
    type Entry,
    type Feed,
    FeedType,
    type Item,
    ItemType,
    type Question,
    Surface,
} from "./inbox-server";
import { GENOS } from "./genos-author";
import { isNumber } from "./linked";
import { type AppLink, type NoteKind, parseLink } from "./links";
import { bodyMarks } from "./marks";
import { appFamily, type ViaApp, VIA_APP_NAMES, writtenBy } from "./via-app";

export interface InboxWords {
    someone: string;
    note: string;
    ask: {
        team: string;
        project: string;
        group: string;
        note: string;
        ownership: string;
        connection: string;
        shareProject: string;
        shareChat: string;
        shareFolder: string;
    };
    said: {
        mentioned: string;
        mentionedIn: string;
        replied: string;
        commented: string;
        /** An AI app of the person's own that Genos has no name for. */
        yourApp: string;
        reacted: string;
        assigned: string;
        assignedYou: string;
        ruleMoved: string;
        closed: string;
        news: string;
        /** Written through an AI app: "via Claude". */
        via: string;
    };
    /** A repeating task that stopped, or lost its person. */
    repeat: {
        pausedTitle: string;
        noAssigneeTitle: string;
        tooManyOpen: string;
        noTasks: string;
        unavailable: string;
        noAssignee: string;
    };
    reminder: {
        message: string;
        messageFrom: string;
        comment: string;
        commentFrom: string;
        todo: string;
        task: string;
        milestone: string;
    };
    digest: string;
    report: string;
    aiApp: AiAppWords;
}

/** What the rows need to know of the person's chats. */
export interface ChatNames {
    /** Null for a direct chat, which is named after the person who wrote. */
    name(chatId: string): string | null;
    ofProject(projectId: number): string | null;
}

export type Target =
    | { app: AppLink }
    | { thread: { chatId: string; rootId: string } }
    /** A report or a digest, by the key of its row: its own screen. */
    | { report: string }
    /** A path of the website, for what the app has no screen for yet. */
    | { web: string };

/** A sentence whose name stands out, wherever the language puts it. */
export interface Sentence {
    before: string;
    name: string;
    after: string;
    /** A reaction named in `after`: the one part of a sentence that may be a picture. */
    emoji?: string;
}

export interface ActivityRow {
    /** `ai`: the app's own mark stands for it. "app": some app without one. */
    picture: { person: string; userId?: string } | { ai: ViaApp } | "bell" | "genos" | "app";
    sentence: Sentence;
    text: string;
    /** `text` is names or titles, or Genos's own words: plain, never pictures. */
    plain?: boolean;
    /** The real mentions and links in `text` (`marks.ts`). */
    marks?: string[];
    /** The AI app it was written through, only on rows that say so: for its mark, and in words. */
    viaApp?: ViaApp;
    via?: string;
    target: Target | null;
}

export const INBOX_PATH = "/workspace/inbox";

/** The app's own name, the same in every language. */

/** A close that no person made: a merged pull request, or another automation. */
const closedByGenos = ({ actor, meta }: Feed): boolean => !actor && meta.taskClosed === true;

/**
 * A project rule moved the person's task (MIP-4431). The server writes the row of an assignment,
 * with the rule's owner as its actor, and nobody assigned anything.
 */
const movedByRule = ({ meta }: Feed): boolean =>
    meta.taskAssign === true && meta.ruleMove === true;

const byGenos = (entry: Feed): boolean => closedByGenos(entry) || movedByRule(entry);

const NOTES: Record<number, NoteKind> = { 1: "personal", 2: "task", 3: "chat" };
const SURFACE_NOTES: Record<number, NoteKind> = {
    [Surface.personalNote]: "personal",
    [Surface.taskNote]: "task",
    [Surface.chatNote]: "chat",
};
const ID = /^[A-Za-z0-9-]{1,64}$/;

const string = (value: unknown): string => (typeof value === "string" ? value : "");
/** An id becomes part of a route, so anything else is left out. */
const id = (value: unknown): string | null => {
    const one = typeof value === "number" ? String(value) : string(value);
    return ID.test(one) ? one : null;
};

const plain = (text: string): Sentence => ({ before: text, name: "", after: "" });

/** The name is put in last, so nothing in it is taken for a part of the sentence. */
function named(template: string, name: string, values: Record<string, string> = {}): Sentence {
    const [before = "", after = ""] = template.split("{name}");
    return { before: format(before, values), name, after: format(after, values) };
}

export const spoken = ({ before, name, after }: Sentence): string => before + name + after;

/** Where an address of the web app leads from here. */
export function targetOf(path: string): Target {
    const link = path.startsWith("/workspace/") ? parseLink(path) : null;
    if (link?.screen === "tasks" && link.part) return { app: link };
    // A link without an id, such as to a milestone, would only open a list.
    if (!link || !("id" in link)) {
        return { web: path.startsWith("/workspace/") ? path : INBOX_PATH };
    }
    if (link.screen !== "chat" || !link.threadId) return { app: link };
    const { id, threadId, commentId } = link;
    // The website's number for a task's thread is looked up by the screen that opens it.
    if (!commentId && isNumber(threadId)) return { app: link };
    // The thread of a task: what is named after "thread" is the task, not a message.
    return commentId
        ? { app: { screen: "task", id: threadId, commentId } }
        : { thread: { chatId: id, rootId: threadId } };
}

const taskTarget = (taskId: unknown, commentId?: unknown): Target | null => {
    const task = id(taskId);
    const comment = id(commentId);
    return task
        ? { app: { screen: "task", id: task, ...(comment && { commentId: comment }) } }
        : null;
};
const noteTarget = (noteId: unknown, kind: NoteKind | undefined): Target | null => {
    const note = id(noteId);
    return note && kind ? { app: { screen: "note", id: note, kind } } : null;
};
const chatTarget = (chatId: unknown): Target | null => {
    const chat = id(chatId);
    return chat ? { app: { screen: "chat", id: chat } } : null;
};

/** Two lines of a message, or what it holds instead of text. */
function wordsOf(body: unknown, stored: string, words: RowWords): string {
    const { media, images, lines } = previewOf(body, words.refs);
    if (!media) return lines.join("\n") || stored;
    const label = media === "image" ? format(words.images, { count: images }) : words.media[media];
    return [label, lines[0]].filter(Boolean).join("\n");
}

// ---- activities --------------------------------------------------------------------------------

function feedTarget({ message, meta, surface, chatId }: Feed): Target | null {
    // Set for someone who can open the task and not the chat.
    const url = string(meta.taskUrl);
    if (/^\/workspace\/tasks\/project\/\d+\/task\/\d+$/.test(url)) {
        return taskTarget(url.split("/").pop(), message?.commentId);
    }
    if (surface === Surface.task) return taskTarget(meta.taskId, meta.commentId);
    if (surface !== null) return noteTarget(meta.noteId, SURFACE_NOTES[surface]);
    if (message?.taskId && (message.commentId || !message.rootId)) {
        return taskTarget(message.taskId, message.commentId);
    }
    const root = id(message?.rootId);
    const chat = id(chatId);
    return root && chat ? { thread: { chatId: chat, rootId: root } } : chatTarget(chatId);
}

/**
 * An AI app writes under its owner's account, so to the owner "Ken mentioned you" is wrong: the
 * app did it, and the push says so (`actor_name_of` of genos-api). Everybody else reads the
 * person, with the app's mark beside it.
 */
function ownApp({ actor, meta }: Feed, userId: string): { family?: ViaApp } | null {
    const via = meta.via as { kind?: unknown } | undefined;
    const byApp = via?.kind === "oauth" || via?.kind === "api_key";
    return byApp && actor?.userId === userId ? { family: writtenBy(meta) } : null;
}

/** As much of a task's title as stands inside a sentence. */
const TITLE_IN_SENTENCE = 48;

function feedSentence(entry: Feed, words: InboxWords, chats: ChatNames, userId: string): Sentence {
    const { actor, message, meta, surface, type } = entry;
    const { said } = words;
    if (movedByRule(entry)) return plain(said.ruleMoved);
    const app = ownApp(entry, userId);
    const name = closedByGenos(entry)
        ? GENOS
        : app
          ? (VIA_APP_NAMES[app.family!] ?? said.yourApp)
          : actor?.name || words.someone;
    const aboutTask = surface === Surface.task || !!message?.commentId || !!message?.taskId;
    // A task by its title; by its number when the server sent none.
    const place = aboutTask
        ? clip(string(meta.taskTitle), TITLE_IN_SENTENCE) ||
          string(meta.displayId) ||
          message?.displayId ||
          ""
        : surface !== null
          ? string(meta.noteTitle) || words.note
          : entry.chatId && chats.name(entry.chatId);
    // The server tells of an assignment as a mention with a flag.
    if (type === FeedType.assigned || (meta.taskAssign === true && place)) {
        return actor && actor.userId !== userId
            ? named(said.assigned, name, { place: place ?? "" })
            : plain(format(said.assignedYou, { place: place ?? "" }));
    }
    if (type === FeedType.mention) {
        return place ? named(said.mentionedIn, name, { place }) : named(said.mentioned, name);
    }
    if (type === FeedType.reply) {
        if (meta.taskClosed === true) return named(said.closed, name, { place: place ?? "" });
        const comment = meta.isComment === true || !!message?.commentId;
        return comment && place
            ? named(said.commented, name, { place })
            : named(said.replied, name);
    }
    if (type === FeedType.reaction) {
        const emoji = string(meta.emoji);
        return { ...named(said.reacted, name, { emoji }), emoji };
    }
    return plain(said.news);
}

function viaOf({ meta }: Feed, words: InboxWords): Pick<ActivityRow, "viaApp" | "via"> {
    const app = writtenBy(meta);
    return app ? { viaApp: app, via: format(words.said.via, { app: VIA_APP_NAMES[app] }) } : {};
}

function appRow({ meta }: Feed, words: InboxWords): ActivityRow {
    const path = aiAppPath(meta);
    const items = Array.isArray(meta.items)
        ? (meta.items as (Record<string, unknown> | null)[])
        : [];
    const family = appFamily(meta.appFamily);
    return {
        picture: family ? { ai: family } : "app",
        sentence: aiAppSentence(meta, words.aiApp),
        // One thing is named in the sentence already.
        text:
            items.length > 1
                ? items
                      .map((item) => string(item?.title))
                      .filter(Boolean)
                      .join(", ")
                : "",
        plain: true,
        target: path ? targetOf(path) : null,
    };
}

function reminder({ optionals }: Item, words: InboxWords["reminder"]): Sentence {
    const from = string(optionals.sender_name);
    if (optionals.kind === "task_reminder") {
        return plain(optionals.is_milestone === true ? words.milestone : words.task);
    }
    if (optionals.kind === "todo_reminder") return plain(words.todo);
    if (optionals.subject === "task_comment") {
        return from ? named(words.commentFrom, from) : plain(words.comment);
    }
    return from ? named(words.messageFrom, from) : plain(words.message);
}

/**
 * The line about a repeat, by its reason. The app words these itself: the server stores them in
 * two languages only, and one of them names a plan.
 */
const REPEAT_REASONS = {
    too_many_open: "tooManyOpen",
    no_tasks: "noTasks",
    plan: "unavailable",
    no_assignee: "noAssignee",
} as const;

function noticeTarget({ optionals }: Item, chats: ChatNames): Target {
    const { note_id, note_type, task_id, gm_id, project_id } = optionals;
    return (
        taskTarget(task_id) ??
        noteTarget(note_id, NOTES[Number(note_type)]) ??
        chatTarget(gm_id) ??
        (typeof project_id === "number" ? chatTarget(chats.ofProject(project_id)) : null) ?? {
            web: INBOX_PATH,
        }
    );
}

const titled = (body: unknown): { title: string; text: string } => {
    const { title, text } = (body ?? {}) as Record<string, unknown>;
    return { title: string(title).trim(), text: string(text).trim() };
};

/** The server's sentence for credits that ran out also sells a plan, which the app does not. */
export const sells = (text: string) => /\bupgrade your plan\b/i.test(text);

/** The server writes this over a digest that has no headline of its own. */
const NO_HEADLINE = "Your Genos digest";

function itemRow(entry: Item, words: InboxWords, rows: RowWords, chats: ChatNames): ActivityRow {
    const { type, body, optionals, sender } = entry;
    if (type === ItemType.reminder) {
        return {
            picture: "bell",
            sentence: reminder(entry, words.reminder),
            text: string(optionals.preview),
            target: targetOf(string(optionals.href)),
        };
    }
    const reason = REPEAT_REASONS[string(optionals.reason) as keyof typeof REPEAT_REASONS];
    if (optionals.kind === "task_repeat" && reason) {
        const { repeat } = words;
        return {
            picture: "genos",
            sentence: plain(reason === "noAssignee" ? repeat.noAssigneeTitle : repeat.pausedTitle),
            // With its last task gone there is no name to put into the line.
            text: string(optionals.task_title)
                ? format(repeat[reason], { title: string(optionals.task_title) })
                : "",
            plain: true,
            target: noticeTarget(entry, chats),
        };
    }
    const { title, text } = titled(body);
    if (type === ItemType.report || type === ItemType.digest) {
        const own = type === ItemType.digest && title === NO_HEADLINE ? "" : title;
        const fallback = type === ItemType.report ? words.report : words.digest;
        return {
            picture: "genos",
            sentence: plain(own || fallback),
            text: sells(text) ? "" : text.replace(/[*_#`]+/g, ""),
            plain: true,
            target: { report: entry.key },
        };
    }
    const { lines } = previewOf(body, rows.refs);
    return {
        picture: sender ? pictureOf(sender, words) : "genos",
        sentence: plain(title || lines[0] || words.said.news),
        text: title ? text : (lines[1] ?? ""),
        plain: true,
        marks: bodyMarks(body, rows.refs),
        target: noticeTarget(entry, chats),
    };
}

/** Who a row is from, for the picture before it. */
function pictureOf(who: Item["sender"], words: InboxWords) {
    return {
        person: who?.name || words.someone,
        ...(who?.userId && { userId: who.userId }),
    };
}

export function activityRow(
    entry: Item | Feed,
    words: InboxWords,
    rows: RowWords,
    chats: ChatNames,
    userId: string
): ActivityRow {
    if (entry.kind === "item") return itemRow(entry, words, rows, chats);
    if (entry.surface === Surface.app || entry.type === FeedType.app) return appRow(entry, words);
    const { message, meta } = entry;
    const own = byGenos(entry) ? null : ownApp(entry, userId);
    const sentence = feedSentence(entry, words, chats, userId);
    const stored = message
        ? wordsOf(message.body, message.text, rows)
        : string(meta.firstLineContent);
    // A task's card can say just its title, which the sentence has said already.
    const title = string(meta.taskTitle).trim();
    const said =
        !!title &&
        stored.trim() === title &&
        spoken(sentence).includes(clip(title, TITLE_IN_SENTENCE));
    return {
        // The sentence names the app already, and its mark is the picture.
        ...(!own && viaOf(entry, words)),
        picture: byGenos(entry)
            ? "genos"
            : own
              ? own.family
                  ? { ai: own.family }
                  : "app"
              : pictureOf(entry.actor, words),
        sentence,
        text: said ? "" : stored,
        ...(message && { marks: bodyMarks(message.body, rows.refs) }),
        target: feedTarget(entry),
    };
}

// ---- requests ----------------------------------------------------------------------------------

type Block = { content?: unknown } | null;
type Part = { type?: unknown; text?: unknown; styles?: { bold?: unknown } } | null;

/** Who asks: the sender, or the person that an older request names first. */
function asker({ sender, body }: Item): string {
    if (sender?.name) return sender.name;
    const content = Array.isArray(body) ? (body[0] as Block)?.content : null;
    const parts = Array.isArray(content) ? (content as Part[]) : [];
    const mention = parts.find((part) => part?.type === "mention") as {
        props?: { userName?: unknown };
    } | null;
    return string(mention?.props?.userName);
}

export interface RequestRow {
    sentence: Sentence;
    person: string;
    /** Whose picture stands before it. */
    userId?: string;
    /** What it is about, such as the name of a note. */
    about: string;
    target: Target | null;
    /** Without an answer by then, something happens anyway. */
    until?: number;
}

export function requestRow(
    entry: Item,
    words: InboxWords,
    rows: RowWords,
    chats: ChatNames
): RequestRow {
    const { type, body, optionals } = entry;
    const person = asker(entry);
    const { title, text } = titled(body);
    const written = title || previewOf(body, rows.refs).lines[0] || text;
    const other = otherSide(entry, words, person);
    if (other) {
        return {
            sentence: other.name ? named(other.ask, other.name) : plain(written),
            person: person || words.someone,
            userId: entry.sender?.userId,
            about: other.about,
            target: null,
            ...(other.until && { until: other.until }),
        };
    }
    const known: Record<number, [template: string, about: unknown, target: Target | null]> = {
        [ItemType.team]: [words.ask.team, optionals.team_name, null],
        [ItemType.project]: [
            words.ask.project,
            optionals.project_name,
            typeof optionals.project_id === "number"
                ? chatTarget(chats.ofProject(optionals.project_id))
                : null,
        ],
        [ItemType.group]: [words.ask.group, optionals.gm_name, chatTarget(optionals.gm_id)],
        [ItemType.note]: [
            words.ask.note,
            optionals.note_title,
            noteTarget(optionals.note_id, NOTES[Number(optionals.note_type)]),
        ],
    };
    const ask = known[type];
    return ask
        ? {
              sentence: person ? named(ask[0], person) : plain(written),
              person: person || words.someone,
              userId: entry.sender?.userId,
              about: string(ask[1]) || boldOf(body, rows),
              target: ask[2],
          }
        : {
              sentence: plain(written),
              person: person || words.someone,
              userId: entry.sender?.userId,
              about: title ? text : "",
              target: null,
          };
}

/** The requests about the team itself, and about another team. */
function otherSide(
    { type, optionals }: Item,
    words: InboxWords,
    person: string
): { ask: string; name: string; about: string; until?: number } | null {
    // A row without the server's fields is said in its own words, like any other.
    if (type === ItemType.ownership && string(optionals.team_name)) {
        const until = Date.parse(string(optionals.deadline)) || undefined;
        return {
            ask: words.ask.ownership,
            name: person,
            about: string(optionals.team_name),
            until,
        };
    }
    if (type === ItemType.connection && string(optionals.requesting_team_name)) {
        return {
            ask: words.ask.connection,
            name: string(optionals.requesting_team_name),
            about: "",
        };
    }
    if (type !== ItemType.share || !string(optionals.owner_team_name)) return null;
    const ask: Record<string, string> = {
        project: words.ask.shareProject,
        channel: words.ask.shareChat,
        note_folder: words.ask.shareFolder,
    };
    const known = ask[string(optionals.object_type)];
    // Another kind is said in the server's own words.
    return {
        ask: known ?? "",
        name: known ? string(optionals.owner_team_name) : "",
        about: string(optionals.object_name),
    };
}

/** Older requests say what they are about only in their own text, in bold. */
function boldOf(body: unknown, rows: RowWords): string {
    const content = Array.isArray(body) ? (body[0] as Block)?.content : null;
    const bold = Array.isArray(content)
        ? (content as Part[]).filter((part) => part?.type === "text" && part.styles?.bold === true)
        : [];
    return contentText(bold, rows.refs).trim();
}

export const questionTarget = ({ taskId, commentId }: Question): Target | null =>
    taskTarget(taskId, commentId);

export const isQuestion = (entry: Entry): entry is Question => entry.kind === "question";
