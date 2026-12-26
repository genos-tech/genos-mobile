/**
 * What an answer of Genos is based on. The model names a source in its text as `[words](task:12)`,
 * and sometimes only as `[task:12]` or a bare id. The first becomes a link, if the server really
 * found that source; the others are taken out. The same rules as on the web, where they are in
 * `citationUtils.ts` and `mergeSources.ts`.
 */
import { targetOf, type Target } from "./inbox-row";

export interface AskSource {
    entity_type: string;
    entity_id: string;
    title?: string | null;
    chat_type?: string | null;
    chat_id?: string | null;
    thread_id?: string | null;
    message_id?: string | null;
    task_id?: string | null;
    task_display_id?: string | null;
    note_id?: string | null;
    note_type?: string | null;
    project_id?: string | null;
    /** Genos made or changed it while it answered. */
    operated?: boolean;
}

const FIELDS = [
    "title",
    "chat_type",
    "chat_id",
    "thread_id",
    "message_id",
    "task_id",
    "task_display_id",
    "note_id",
    "note_type",
    "project_id",
] as const;

/** Only what the app reads, so a long text the server found is not kept in memory. */
export function asSources(value: unknown): AskSource[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((one: Record<string, unknown> | null): AskSource[] => {
        if (typeof one?.entity_type !== "string" || typeof one.entity_id !== "string") return [];
        const source: AskSource = { entity_type: one.entity_type, entity_id: one.entity_id };
        for (const field of FIELDS) {
            const found = one[field];
            if (typeof found === "string" && found) source[field] = found;
            else if (typeof found === "number") source[field] = String(found);
        }
        if (one.operated === true) source.operated = true;
        return [source];
    });
}

/** The name of a source in the text of an answer. A chat's id comes without its "chat:". */
export const sourceKey = ({ entity_type, entity_id }: AskSource): string =>
    entity_id.startsWith(`${entity_type}:`) ? entity_id : `${entity_type}:${entity_id}`;

/**
 * Each list says "these exist", never "these are all". A source keeps its place, and what comes
 * later adds to it. `asSources` left out what is empty, so nothing known is lost.
 */
export function mergeSources(held: AskSource[], incoming: AskSource[]): AskSource[] {
    const merged = new Map(held.map((source) => [sourceKey(source), source]));
    for (const source of incoming) {
        const key = sourceKey(source);
        const before = merged.get(key);
        merged.set(key, before ? { ...before, ...source, entity_id: before.entity_id } : source);
    }
    return [...merged.values()];
}

// ---- where a source leads ----------------------------------------------------------------------

/** The website's address of a source, after the host. */
export function pathOf(source: AskSource): string | null {
    const { chat_type, chat_id, thread_id, message_id, task_id, note_id, project_id } = source;
    const tasks = `/workspace/tasks/project/${project_id}`;
    switch (source.entity_type) {
        case "milestone": {
            const id = /^milestone:(\d+)$/.exec(sourceKey(source))?.[1];
            if (project_id && id) return `${tasks}/milestone/${id}`;
            return project_id && task_id ? `${tasks}/task/${task_id}` : null;
        }
        case "task":
            return task_id ? `${tasks}/task/${task_id}` : null;
        case "project":
            return project_id ? tasks : null;
        case "chat": {
            if (!chat_type || !chat_id) return null;
            const chat = `/workspace/chat/${chat_type}/${chat_id}`;
            const thread = thread_id ? `${chat}/thread/${thread_id}` : chat;
            return message_id ? `${thread}/message/${message_id}` : thread;
        }
        case "note":
            if (!note_id) return null;
            if (source.note_type === "personal") return `/workspace/notes/my/${note_id}`;
            if (source.note_type === "task") {
                return `/workspace/notes/task/project/${project_id}/note/${note_id}`;
            }
            return source.note_type === "chat"
                ? `/workspace/notes/chat/${chat_type}/${chat_id}/note/${note_id}`
                : null;
        case "todo": {
            const [, day, item] =
                /^todo:(\d{4}-\d{2}-\d{2})(?::item:(\d+))?$/.exec(source.entity_id) ?? [];
            return day ? `/workspace/todo/${day}${item ? `/item/${item}` : ""}` : null;
        }
        default:
            return null;
    }
}

/** What opens when the source is tapped: a screen of the app, else its page on the website. */
export function sourceTarget(source: AskSource): Target | null {
    const path = pathOf(source);
    return path ? targetOf(path) : null;
}

// ---- names of sources in the text --------------------------------------------------------------

const UUID = "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}";
const KINDS = "(?:chat|task|note|project|todo|milestone)";
/** A chat without its "chat:". Its id starts like a number, so "[pm: notes]" is only text. */
const CHAT = "(?:dm|gm|pm|mdm):[0-9a-fA-F]";
const EVENT = `calendar_event:${UUID}:[\\w-]+`;
/** One name, up to a character that cannot be in it. */
const token = (end: string) => `(?:${KINDS}:[^${end}\\s]+|${EVENT}|${CHAT}[^${end}\\s]*)`;

const SEPARATORS = ",;、，";
/** The words of a link. They can have brackets of their own, as in a title like "[Bug] ...". */
const WORDS = "\\[((?:\\[[^[\\]]*\\]|[^[\\]])+?)\\]";
const LINK = new RegExp(`${WORDS}\\((${token(")")})\\)`, "g");
const SINGLE = new RegExp(`[ \\t]?\\[(${token("\\]")})\\](?!\\()`, "g");
const MEMBER = token(`\\]${SEPARATORS}`);
const GROUP = new RegExp(
    `[ \\t]?\\[\\s*(${MEMBER}(?:\\s*[${SEPARATORS}]\\s*${MEMBER})+)\\s*\\](?!\\()`,
    "g"
);
/** An id in the middle of the text. A word such as "note: buy milk" has no digit in its place. */
const BARE = new RegExp(
    `[ \\t]?(?<![\\w:/.-])(?:` +
        `(?:${KINDS}|calendar_event|dm|gm|pm|mdm):[\\w:-]*${UUID}[\\w:-]*` +
        `|${KINDS}:[\\w:-]*\\d[\\w:-]*` +
        `|${CHAT}[\\w:-]*)`,
    "g"
);
const ONLY_A_NAME = new RegExp(`^${token("\\s")}$`);
const HAS_UUID = new RegExp(UUID);

/** Code, at every other place of a split. A name in it is an example. */
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/;

/** Stands where something was taken out, so only the brackets around it are tidied. */
const GONE = "\uE000";
const PAIRS = ["()", "[]", "（）", "［］", "【】", "〔〕", "「」", "『』", "〈〉", "《》"];
const EMPTY_BRACKETS = new RegExp(
    `[ \\t]?(?:${PAIRS.map(
        ([open, close]) =>
            `[${open}][\\s${SEPARATORS}]*${GONE}[\\s${SEPARATORS}${GONE}]*[${close === "]" ? "\\]" : close}]`
    ).join("|")})`,
    "g"
);
const ROW_OF_GONE = new RegExp(`${GONE}(?:[ \\t]*[${SEPARATORS}][ \\t]*${GONE})+`, "g");

/** The address of a source inside the text that `cite` returns. */
export const SOURCE_SCHEME = "genos-source:";

type Known = ReadonlyMap<string, AskSource>;

export const byKey = (sources: AskSource[]): Known =>
    new Map(sources.map((source) => [sourceKey(source), source]));

/**
 * The source a name stands for. Only an exact name counts, but the end of a chat's name is often
 * wrong: then the same chat is taken.
 */
function resolve(name: string, known: Known): string | null {
    const full = /^(?:dm|gm|pm|mdm):/.test(name) ? `chat:${name}` : name;
    if (known.has(full)) return full;
    const keys = [...known.keys()];
    if (full.startsWith("calendar_event:")) {
        return keys.find((key) => key.toLowerCase() === full.toLowerCase()) ?? null;
    }
    if (!full.startsWith("chat:")) return null;
    const parts = full.split(":");
    for (let length = parts.length; length >= 3; length -= 1) {
        const base = parts.slice(0, length).join(":");
        if (known.has(base)) return base;
        const longer = keys.find((key) => key.startsWith(`${base}:`));
        if (longer) return longer;
    }
    return null;
}

/** Takes the names out. `onName` hears each one, also those the server did not find. */
function takeOut(
    answer: string,
    known: Known,
    labelFor: (source: AskSource) => string,
    onName: (name: string) => void = () => {}
): string {
    return answer
        .replaceAll(GONE, "")
        .replace(LINK, (_, label: string, name: string) => {
            onName(name);
            const key = resolve(name, known);
            const isName = ONLY_A_NAME.test(label.trim()) || HAS_UUID.test(label);
            if (!key) return isName ? GONE : label;
            const title = () => labelFor(known.get(key)!).replace(/[[\]]/g, "").trim();
            return `[${isName ? title() : label}](${SOURCE_SCHEME}${key})`;
        })
        .replace(GROUP, (_, names: string) => {
            names.split(new RegExp(`\\s*[${SEPARATORS}]\\s*`)).forEach(onName);
            return GONE;
        })
        .replace(SINGLE, (_, name: string) => {
            onName(name);
            return GONE;
        })
        .replace(BARE, (name) => {
            onName(name.trim());
            return GONE;
        });
}

/**
 * The answer with its links to sources, and without every other name. `labelFor` gives the words
 * for a link whose own words are only an id.
 */
export const cite = (
    answer: string,
    known: Known,
    labelFor: (source: AskSource) => string
): string =>
    answer
        .split(CODE)
        .map((part, index) =>
            index % 2
                ? part
                : takeOut(part, known, labelFor)
                      .replace(ROW_OF_GONE, GONE)
                      .replace(new RegExp(`[ \\t]+${GONE}`, "g"), GONE)
                      .replace(EMPTY_BRACKETS, "")
                      .replaceAll(GONE, "")
        )
        .join("");

/** The answer as a person copies it: a source is only its words, for its address works only here. */
export const wordsOf = (...answer: Parameters<typeof cite>): string =>
    cite(...answer).replace(new RegExp(`${WORDS}\\(${SOURCE_SCHEME}[^)]*\\)`, "g"), "$1");

/** The sources an answer names, and those Genos made or changed. The others were only looked at. */
export function citedSources(answer: string, sources: AskSource[]): AskSource[] {
    const known = byKey(sources);
    const cited = new Set<string | null>();
    const prose = answer.split(CODE).filter((_, index) => index % 2 === 0);
    takeOut(
        prose.join("\n"),
        known,
        () => "",
        (name) => cited.add(resolve(name, known))
    );
    const shown = sources.filter((one) => one.operated || cited.has(sourceKey(one)));
    // A milestone is also a task. One row for it is enough.
    const milestones = new Set(
        shown.filter((one) => one.entity_type === "milestone").map((one) => one.task_id)
    );
    return shown.filter(
        (one) => one.entity_type !== "task" || !one.task_id || !milestones.has(one.task_id)
    );
}
