/** A change that Genos made after a yes, and that can still be taken back for a while. */
import { ApiError } from "./api";

export interface UndoStep {
    stepId: number;
    /** Where it stood in the answer: the latest is taken back first. */
    step: number;
    tool: string;
    /** When it can no longer be undone. */
    until: number;
    state: "ready" | "undoing" | "undone" | "refused";
    /** What the undo did: took away what was made, or put all or a part back. */
    did?: "deleted" | "restored" | "partly";
    /** Why it did not. "failed" may be tried again. */
    why?: "changed" | "expired" | "denied" | "done" | "failed";
    /** The task that was made, where one was (and the server says which). */
    task?: { id: string; projectId: string | null; title: string };
}

type Values = Record<string, unknown>;

/** As the stream and an earlier conversation tell it. Null when it cannot be used. */
export function readUndo(value: unknown, step = 0, tool = ""): UndoStep | null {
    const row = value && typeof value === "object" ? (value as Values) : null;
    const stepId = row?.step_id;
    const until = Date.parse(String(row?.available_until));
    if (typeof stepId !== "number" || !Number.isFinite(until)) return null;
    const made = row!.task as Values | undefined;
    const task =
        made && typeof made.title === "string" && typeof made.task_id === "number"
            ? {
                  id: String(made.task_id),
                  projectId: typeof made.project_id === "number" ? String(made.project_id) : null,
                  title: made.title,
              }
            : undefined;
    return {
        ...(task && { task }),
        stepId,
        step: typeof row!.step === "number" ? row!.step : step,
        tool: typeof row!.tool_name === "string" ? row!.tool_name : tool,
        until,
        state: typeof row!.undone_at === "string" ? "undone" : "ready",
    };
}

/** The latest first. */
export const readUndos = (value: unknown): UndoStep[] =>
    (Array.isArray(value) ? value : [])
        .flatMap((one) => readUndo(one) ?? [])
        .sort((a, b) => b.step - a.step || b.stepId - a.stepId);

export function undone(answer: unknown): Pick<UndoStep, "state" | "did"> {
    const { action, skipped } = (answer ?? {}) as Values;
    const partly = Array.isArray(skipped) && skipped.length > 0;
    const did = action === "deleted" ? "deleted" : partly ? "partly" : "restored";
    return { state: "undone", did };
}

const WHY: Record<string, NonNullable<UndoStep["why"]>> = {
    changed_since: "changed",
    expired: "expired",
    permission_lost: "denied",
    archived: "denied",
    not_found: "denied",
    not_undoable: "denied",
    already_undone: "done",
};

export function notUndone(error: unknown): Pick<UndoStep, "state" | "why"> {
    const code = error instanceof ApiError ? error.code : undefined;
    const why = code && Object.hasOwn(WHY, code) ? WHY[code]! : "failed";
    return why === "done" ? { state: "undone" } : { state: "refused", why };
}
