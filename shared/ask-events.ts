/** What the server sends while Genos answers: one JSON object in each line. */
import { type AskSource, asSources } from "./ask-sources";
import { readUndo, type UndoStep } from "./ask-undo";

/** A change that Genos wants to make, and that waits for the person's yes. */
export interface AskCard {
    step: number;
    tool: string;
    args: Record<string, unknown>;
    token: string;
    runId: string;
    /** It has more to show than its arguments, such as who receives a message. */
    more: boolean;
    /** It cannot be taken back. */
    final: boolean;
}

export type AskEvent =
    | {
          type: "step";
          step: number;
          tool: string;
          state: "running" | "done" | "failed";
          /** It changed something, and that can be taken back. */
          undo?: UndoStep;
      }
    | { type: "sources"; sources: AskSource[] }
    | { type: "text"; text: string }
    | { type: "card"; card: AskCard }
    | { type: "done"; sessionId?: string; runId?: string }
    | { type: "error"; message: string };

type Values = Record<string, unknown>;

export const isValues = (value: unknown): value is Values =>
    !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" ? value : "");

const STEPS: Record<string, "running" | "done" | "failed"> = {
    tool_call_start: "running",
    tool_call_result: "done",
    tool_call_error: "failed",
};

/** The card as the stream and an earlier conversation both send it. Null when it cannot work. */
export function asCard(value: unknown): AskCard | null {
    if (!isValues(value)) return null;
    const [tool, token, runId] = [value.tool_name, value.approval_token, value.run_id].map(text);
    if (!tool || !token || !runId) return null;
    return {
        step: Number(value.step) || 0,
        tool,
        args: isValues(value.arguments) ? value.arguments : {},
        token,
        runId,
        more: value.chat != null,
        final: value.undoable === false,
    };
}

/** Null for a line that is no event, or one that this app does not know. */
export function readEvent(line: string): AskEvent | null {
    let event: unknown;
    try {
        event = JSON.parse(line);
    } catch {
        return null;
    }
    if (!isValues(event)) return null;
    const type = text(event.type);
    const state = Object.hasOwn(STEPS, type) ? STEPS[type] : undefined;
    if (state) {
        const step = Number(event.step) || 0;
        const tool = text(event.tool_name);
        const undo = state === "done" ? readUndo(event.undo, step, tool) : null;
        return { type: "step", step, tool, state, ...(undo && { undo }) };
    }
    switch (type) {
        case "sources":
            return { type: "sources", sources: asSources(event.sources) };
        case "answer_delta":
            return { type: "text", text: text(event.text) };
        case "tool_call_pending_approval": {
            const card = asCard(event);
            // Without its token nobody can say yes or no.
            return card ? { type: "card", card } : { type: "error", message: "" };
        }
        case "done":
            return {
                type: "done",
                sessionId: text(event.session_id) || undefined,
                runId: text(event.run_id) || undefined,
            };
        case "error":
            return { type: "error", message: text(event.message) };
        default:
            return null;
    }
}

/** Puts lines together again: a piece of the stream ends anywhere. */
export function createLines(onLine: (line: string) => void) {
    let rest = "";
    return {
        push(piece: string) {
            const lines = (rest + piece).split("\n");
            rest = lines.pop()!;
            for (const line of lines) if (line.trim()) onLine(line);
        },
        /** The last line may have no line break. */
        end() {
            const line = rest;
            rest = "";
            if (line.trim()) onLine(line);
        },
    };
}
