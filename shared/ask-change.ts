/**
 * What a change that waits for a yes will do, as something a phone can show. The rule: a person
 * never allows what they were not shown. So anything this file does not know, or cannot name, gives
 * null, and the change is looked at on the web.
 */
import type { AskCard } from "./ask-events";
import type { AskSource } from "./ask-sources";
import type { Inline } from "./body";
import { readMarkdown } from "./markdown";

export type ChangeKind = "createTask" | "updateTask" | "comment" | "note";

export type ChangeField =
    | "title"
    | "status"
    | "reason"
    | "project"
    | "milestone"
    | "parent"
    | "assignee"
    | "due"
    | "start"
    | "priority"
    | "effort"
    | "tags"
    | "collaborators"
    | "place"
    | "folder"
    | "task"
    | "chat";

export interface ChangeRow {
    field: ChangeField;
    /** Empty: what is there now is taken away. */
    value: string;
    /** What is there now, when the server said it. */
    before?: string;
}

export interface Change {
    kind: ChangeKind;
    /** What it is about: the new title, or the id of the task that is changed. */
    subject: string;
    rows: ChangeRow[];
    /** The text, as Markdown, and what becomes of the one that is there. */
    body?: { text: string; as: "new" | "replaces" | "end" | "start" | "removed" };
    /** The server says that it cannot be taken back. */
    final: boolean;
}

/** A longer text is read on a larger screen. */
const LONGEST = 1_500;
/** A number or an id in place of a name: the server could not name it for this person. */
const NO_NAME = /^(?:\d+|[0-9a-f]{32})$/i;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/**
 * What the server reads in a text and the app would draw as plain words, or not at all: a person or
 * a group to tell, something in Genos, a picture, a tag, a link without words or with its address
 * somewhere else.
 */
const HIDDEN = /\]\(\s*<?\s*(?!https?:\/\/)|\[\s*\]\(|!\[|<\/?[a-z!](?!ttps?:)|^\s*\[[^\]]+\]:/im;

/** A day that the calendar has. */
function isDay(day: string): boolean {
    const at = Date.parse(`${day}T00:00:00Z`);
    return !Number.isNaN(at) && new Date(at).toISOString().startsWith(day);
}

/** Thrown inside this file only. */
const UNKNOWN = new Error("not for the phone");

type Args = Record<string, unknown>;
type Read = (value: unknown) => string;

const words: Read = (value) => {
    if (typeof value !== "string") throw UNKNOWN;
    return value.trim();
};
const name: Read = (value) => {
    const said = words(value);
    // An id is also written in brackets, without its lines, or as a "urn:uuid:".
    if (NO_NAME.test(said.replace(/^urn:uuid:|[{}\s-]/gi, ""))) throw UNKNOWN;
    return said;
};
const date: Read = (value) => {
    const day = words(value).slice(0, 10);
    if (day && !isDay(day)) throw UNKNOWN;
    return day;
};
const list =
    (one: Read): Read =>
    (value) => {
        if (!Array.isArray(value)) throw UNKNOWN;
        return value.map(one).join(", ");
    };

/** In the order they are shown. */
const TASK: [string, ChangeField, Read][] = [
    ["status", "status", words],
    ["reason", "reason", words],
    ["project_id", "project", name],
    ["milestone_id", "milestone", name],
    ["parent_task_id", "parent", name],
    ["assignee_id", "assignee", name],
    ["due_date", "due", date],
    ["start_date", "start", date],
    ["priority", "priority", words],
    ["effort_level", "effort", words],
    ["tags", "tags", list(words)],
    ["collaborators", "collaborators", list(name)],
];

/** Reads arguments one by one, and knows which were not read. */
function reader(args: Args) {
    const left = new Map(Object.entries(args).filter(([, value]) => value != null));
    const take = (key: string) => {
        const value = left.get(key);
        left.delete(key);
        return value;
    };
    return {
        has: (key: string) => left.has(key),
        take,
        text: (key: string) => {
            const text = words(take(key));
            if (text.length > LONGEST || HIDDEN.test(text)) throw UNKNOWN;
            return text;
        },
        rows(fields: typeof TASK, before: Args = {}, clears = false): ChangeRow[] {
            return fields.flatMap(([key, field, read]): ChangeRow[] => {
                if (!left.has(key)) return [];
                const value = read(take(key));
                // For something new, nothing is the same as not said.
                if (!value && !clears) return [];
                const was = before[key] == null ? "" : read(before[key]);
                return [{ field, value, ...(was && { before: was }) }];
            });
        },
        end() {
            if (left.size) throw UNKNOWN;
        },
    };
}

const ofTask = (keys: string[]) => TASK.filter(([key]) => keys.includes(key));
const NEW_TASK = TASK.filter(([key]) => key !== "reason");
/**
 * Not a move: to another project, parent or milestone it takes sub-tasks along and changes more than
 * it says. Not the tags: the new ones replace all, and the server does not say which are lost.
 */
const CHANGED_TASK = ofTask([
    "status",
    "reason",
    "due_date",
    "start_date",
    "priority",
    "effort_level",
    "collaborators",
]);
const NOTE_PLACES = new Set(["personal", "team", "task", "chat"]);

function read({ tool, args }: AskCard): Omit<Change, "final"> {
    const from = reader(args);
    switch (tool) {
        case "create_task": {
            const subject = words(from.take("title"));
            const rows = from.rows(NEW_TASK);
            const text = from.has("content_text") ? from.text("content_text") : "";
            from.end();
            return {
                kind: "createTask",
                subject,
                rows,
                ...(text && { body: { text, as: "new" } }),
            };
        }
        case "update_task": {
            const subject = name(from.take("task_id"));
            const before = (from.take("current") ?? {}) as Args;
            // Only a check of the server that nobody else changed the text meanwhile.
            from.take("base_body_hash");
            const title = from.has("title") ? words(from.take("title")) : "";
            if (args.status === "Deleted") throw UNKNOWN;
            // The new ones replace all, so those of now have to be known.
            if (from.has("collaborators") && !("collaborators" in before)) throw UNKNOWN;
            const rows = from.rows(CHANGED_TASK, before, true);
            let body: Change["body"];
            for (const [key, as] of [
                ["content_text", "replaces"],
                ["body_append", "end"],
                ["body_prepend", "start"],
            ] as const) {
                if (!from.has(key)) continue;
                const text = from.text(key);
                if (body) throw UNKNOWN;
                body = { text, as: as === "replaces" && !text ? "removed" : as };
            }
            from.end();
            if (title) rows.unshift({ field: "title", value: title });
            return { kind: "updateTask", subject, rows, ...(body && { body }) };
        }
        case "add_comment": {
            const subject = name(from.take("task_id"));
            const text = from.text("body_text");
            from.end();
            return { kind: "comment", subject, rows: [], body: { text, as: "new" } };
        }
        case "create_note": {
            const subject = words(from.take("title"));
            const place = words(from.take("note_type")).toLowerCase();
            if (!NOTE_PLACES.has(place)) throw UNKNOWN;
            const rows: ChangeRow[] = [{ field: "place", value: place }];
            if (place === "chat") {
                // The id says nothing to a person; the server adds the name.
                // As an address it can also name a thread.
                if (!UUID.test(words(from.take("chat_id")))) throw UNKNOWN;
                rows.push({ field: "chat", value: name(from.take("chat_name")) });
            }
            if (place === "task") {
                rows.push(...from.rows(ofTask(["project_id"])));
                rows.push(...from.rows([["task_id", "task", name]]));
            } else if (place !== "chat") rows.push(...from.rows([["folder_id", "folder", name]]));
            const text = from.has("content_text") ? from.text("content_text") : "";
            from.end();
            return { kind: "note", subject, rows, ...(text && { body: { text, as: "new" } }) };
        }
        default:
            throw UNKNOWN;
    }
}

/** Null: it has to be looked at on the web. */
export function changeOf(card: AskCard): Change | null {
    if (card.more) return null;
    try {
        const change = read(card);
        const { subject, rows, body } = change;
        // A card that says nothing asks for a blind yes.
        if (!subject || (!rows.length && !body && change.kind !== "createTask")) return null;
        return { ...change, final: card.final };
    } catch (error) {
        if (error === UNKNOWN) return null;
        throw error;
    }
}

/** The title of the task that is changed, if the answer found it. Its id alone says little. */
export const subjectSource = (change: Change, sources: AskSource[]): AskSource | undefined =>
    sources.find(
        ({ entity_type, task_display_id }) =>
            entity_type === "task" && task_display_id === change.subject
    );

/** The addresses behind words. A person who allows a text has to see where its links lead. */
export function addressesOf(text: string): string[] {
    const found = new Set<string>();
    const look = (runs: Inline[]) => {
        for (const { href, text: words } of runs) if (href && words !== href) found.add(href);
    };
    for (const block of readMarkdown(text)) {
        if (block.kind === "text") look(block.content);
        else if (block.kind === "table") block.rows.flat().forEach(look);
    }
    return [...found];
}
