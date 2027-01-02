/**
 * Why the server did not take a text or a file: `422 {error, code, found}` from the API, or
 * `refusal: {code, error, found}` in the answer of the live connection.
 *
 * `found` is the word or link, for the writer alone: it is shown to them and goes nowhere else. So
 * a refusal is never a property of an error (errors are written to logs); it is kept beside it.
 */
import { format } from "./format";

export type RefusalKind = "link" | "file" | "word" | "cropped";

export interface Refusal {
    kind: RefusalKind;
    found?: string;
}

const KINDS: Record<string, RefusalKind> = {
    filter_link: "link",
    filter_file: "file",
    filter_word: "word",
    picture_cropped: "cropped",
};

/** The refusal in an answer's body or an ack's `refusal`, or null for anything else. */
export function refusalFrom(payload: unknown): Refusal | null {
    const { code, found } = (payload ?? {}) as { code?: unknown; found?: unknown };
    if (typeof code !== "string" || !Object.hasOwn(KINDS, code)) return null;
    return { kind: KINDS[code]!, ...(typeof found === "string" && found ? { found } : {}) };
}

const refusals = new WeakMap<object, Refusal>();

/** Keeps the refusal in `payload`, if it is one, beside the error that is about to be thrown. */
export function withRefusal<E extends object>(error: E, payload: unknown): E {
    const refusal = refusalFrom(payload);
    if (refusal) refusals.set(error, refusal);
    return error;
}

export const refusalOf = (error: unknown): Refusal | null =>
    (typeof error === "object" && error !== null && refusals.get(error)) || null;

export interface RefusalWords {
    /** "{reason}" in each. */
    sent: string;
    saved: string;
    added: string;
    link: string;
    file: string;
    word: string;
    /** "{found}": one sentence that names the word, where an app has it. */
    wordNamed?: string;
    cropped: string;
    /** "{found}" */
    quoted: string;
}

/** A long address is cut: the line says what was found, the box still holds all of it. */
const FOUND_SHOWN = 60;

/** "Not sent: a word that isn't allowed “…”" */
export function refusalLine(
    words: RefusalWords,
    action: "sent" | "saved" | "added",
    { kind, found }: Refusal
): string {
    const shown = found && found.length > FOUND_SHOWN ? `${found.slice(0, FOUND_SHOWN)}…` : found;
    if (kind === "word" && shown && words.wordNamed) {
        return format(words[action], { reason: format(words.wordNamed, { found: shown }) });
    }
    const sentence = format(words[action], { reason: words[kind] });
    if (!shown) return sentence;
    return `${sentence} ${format(words.quoted, { found: shown })}`;
}

/** What the filter did not take, by the field it was written in: a chat's id, or a thread's root. */
export function createRefusals() {
    const byField = new Map<string, Refusal>();
    const listeners = new Set<() => void>();
    const change = () => listeners.forEach((listener) => listener());
    return {
        get: (field: string): Refusal | null => byField.get(field) ?? null,
        set(field: string, refusal: Refusal) {
            byField.set(field, refusal);
            change();
        },
        clear(field: string) {
            if (byField.delete(field)) change();
        },
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
    };
}

export type Refusals = ReturnType<typeof createRefusals>;
