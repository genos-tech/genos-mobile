/**
 * What a question to Genos points at: what was named with "@", "#" or "/", the message it was
 * asked from, and the task or thread a conversation is about. The server gets what the web sends.
 */
import { mentionQuery } from "./mentions";
import type { Choice } from "./naming";

export type AskRef =
    | { kind: "user"; userId: string; label: string }
    | { kind: "group"; groupId: number; label: string }
    | { kind: "task"; taskId: number; label: string }
    | { kind: "note"; noteType: 1 | 2 | 3; noteId: number; label: string }
    | { kind: "chat"; chatType: number; chatId: string; label: string }
    | { kind: "project"; projectId: number; label: string }
    | { kind: "message"; messageId: string; label: string }
    | { kind: "skill"; skillId: string; label: string };

/** A conversation about one thing. The server reads it by the asker's own access. */
export type AskAbout =
    | { kind: "task"; taskId: number; label: string; milestone?: boolean }
    | { kind: "thread"; chatType: number; chatId: string; rootId: string };

export type AskSign = "@" | "#" | "/";

export const signOf = ({ kind }: AskRef): AskSign =>
    kind === "user" || kind === "group" ? "@" : kind === "skill" ? "/" : "#";

/** What stands in the question for it. */
export const tokenOf = (ref: AskRef) => `${signOf(ref)}${ref.label}`;

const LONGEST_QUERY = 30;
/** A skill's name, as the server writes it. */
const SKILL = /^\/([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)/;

/**
 * What is being typed after a sign that ends at the cursor. "/" only starts a question. Null
 * after something that was picked: that name is finished.
 */
export function askTrigger(
    text: string,
    cursor: number,
    picked: readonly AskRef[] = []
): { sign: AskSign; from: number; query: string } | null {
    const found = typedAt(text, cursor);
    const done = picked.some((ref) => {
        const token = `${tokenOf(ref)} `;
        return (
            !!found && text.startsWith(token, found.from) && cursor >= found.from + token.length
        );
    });
    return done ? null : found;
}

function typedAt(
    text: string,
    cursor: number
): { sign: AskSign; from: number; query: string } | null {
    if (cursor < 1) return null;
    if (text.startsWith("/") && !/\s/.test(text.slice(0, cursor))) {
        return { sign: "/", from: 0, query: text.slice(1, cursor) };
    }
    const at = mentionQuery(text, cursor);
    const hash = text.lastIndexOf("#", cursor - 1);
    if (hash >= 0 && (!at || hash > at.from)) {
        const query = text.slice(hash + 1, cursor);
        // "C#", an address and a heading are words. Languages without spaces go straight on.
        const starts =
            !/[A-Za-z0-9._\/-]/.test(text[hash - 1] ?? "") &&
            !/https?:\/\/\S*$/i.test(text.slice(0, hash));
        if (starts && query.length <= LONGEST_QUERY && !/^\s|[\n#]/.test(query)) {
            return { sign: "#", from: hash, query };
        }
    }
    return at ? { sign: "@", ...at } : null;
}

/** The question with the token in place of what was typed, and where the cursor goes. */
export function insertRef(
    text: string,
    cursor: number,
    from: number,
    ref: AskRef
): { text: string; cursor: number } {
    const before = `${text.slice(0, from)}${tokenOf(ref)} `;
    return { text: before + text.slice(cursor).replace(/^ /, ""), cursor: before.length };
}

/** The text after what is there, so that nothing typed is lost. */
export function appendRef(text: string, ref: AskRef): string {
    const before = text.replace(/\s+$/, "");
    return `${before ? `${before} ` : ""}${tokenOf(ref)} `;
}

const stands = (text: string, token: string) => {
    for (let at = text.indexOf(token); at >= 0; at = text.indexOf(token, at + 1)) {
        const before = text[at - 1];
        const after = text[at + token.length];
        // "#KSK-1" is not in "#KSK-12". Languages without spaces go straight on.
        const word = /[A-Za-z0-9_]/;
        if ((!before || !word.test(before)) && (!after || !word.test(after))) return at;
    }
    return -1;
};

/** Those whose token is still in the question. What was deleted from it is not sent. */
export function refsIn(text: string, picked: readonly AskRef[]): AskRef[] {
    let rest = text;
    const longestFirst = [...picked].sort((a, b) => b.label.length - a.label.length);
    return longestFirst.filter((ref) => {
        const token = tokenOf(ref);
        const at = stands(rest, token);
        if (at < 0 || (ref.kind === "skill" && at !== 0)) return false;
        // The same place is not two things.
        rest = `${rest.slice(0, at)}${" ".repeat(token.length)}${rest.slice(at + token.length)}`;
        return true;
    });
}

export type WireMention = Record<string, string | number>;

/** `mentions` of the ask, as the web sends them. A skill goes on its own. */
export function wireMentions(refs: readonly AskRef[]): WireMention[] {
    return refs.flatMap((ref): WireMention[] => {
        const { label } = ref;
        switch (ref.kind) {
            case "user":
                return [{ type: "user", user_id: ref.userId, label }];
            case "group":
                return [{ type: "group", group_id: ref.groupId, label }];
            case "task":
                return [{ type: "task", task_id: ref.taskId, label }];
            case "note":
                return [{ type: "note", note_type: ref.noteType, note_id: ref.noteId, label }];
            case "chat":
                return [{ type: "chat", chat_type: ref.chatType, chat_id: ref.chatId, label }];
            case "project":
                return [{ type: "project", project_id: ref.projectId, label }];
            case "message":
                return [{ type: "message", message_id: ref.messageId, label }];
            case "skill":
                return [];
        }
    });
}

export type WireSkill = { id: string; version_no?: number } | { name: string; optional: true };

/**
 * The skill that "/name" at the start asks for. A name that was only typed is optional: the
 * server takes one that names no skill as an ordinary question.
 */
export function wireSkill(question: string, refs: readonly AskRef[]): WireSkill | undefined {
    const picked = refs.find((ref) => ref.kind === "skill");
    if (picked?.kind === "skill") return { id: picked.skillId };
    const name = SKILL.exec(question)?.[1];
    return name && name.length >= 2 && name.length <= 40 ? { name, optional: true } : undefined;
}

const NOTE_TYPES: Record<string, 1 | 2 | 3> = { my: 1, team: 1, shared: 1, task: 2, chat: 3 };
const GROUP_CHAT = 2;

/** What was chosen from the list that a message field also offers. */
export function refOfChoice(choice: Choice): AskRef | null {
    if (choice.kind === "person") {
        const { userId, name } = choice.person;
        return { kind: "user", userId, label: name };
    }
    if (choice.kind === "group") {
        const groupId = Number(choice.group.id);
        return { kind: "group", groupId, label: choice.group.name };
    }
    const props = choice.part.props as Record<string, string>;
    switch (choice.kind) {
        case "task":
        case "milestone": {
            const taskId = Number(props.taskId);
            // Its number is short in a small field, and says which one it is.
            const label = props.displayId || choice.title;
            return taskId ? { kind: "task", taskId, label } : null;
        }
        case "note": {
            const noteType = NOTE_TYPES[props.noteKind ?? ""];
            const noteId = Number(props.noteId);
            if (!noteType || !noteId) return null;
            return { kind: "note", noteType, noteId, label: choice.title };
        }
        case "chat":
            return {
                kind: "chat",
                chatType: GROUP_CHAT,
                chatId: props.chatId ?? "",
                label: choice.title,
            };
        case "project": {
            const projectId = Number(props.projectId);
            return projectId ? { kind: "project", projectId, label: choice.title } : null;
        }
    }
}

/** The longest name of the writer that stands in a message's token. */
const LONGEST_NAME = 30;

/** A message is told by who wrote it and when, as on the web. */
export function messageRef(
    messageId: string,
    writer: string,
    time: string,
    picked: readonly AskRef[]
): AskRef {
    const base = `${writer.slice(0, LONGEST_NAME).trim()} ${time}`;
    const others = new Set(
        picked.flatMap((ref) =>
            ref.kind === "message" && ref.messageId === messageId ? [] : [ref.label]
        )
    );
    let label = base;
    for (let n = 2; others.has(label); n += 1) label = `${base} (${n})`;
    return { kind: "message", messageId, label };
}
