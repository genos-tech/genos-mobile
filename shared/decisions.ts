/** The decisions of a team, newest first: what was decided, why, and by whom. Read only. */
import type { Api } from "./api";

export interface Decision {
    noteId: string;
    kind: "personal" | "task";
    title: string;
    why: string;
    at: number;
    /** A person, or an AI app. Null where nothing says which. */
    by: { name: string } | { app: string | null } | null;
    projectName: string;
    /** A later decision changed it. */
    replaced: boolean;
}

export interface DecisionPage {
    rows: Decision[];
    /** Where the next page starts. Null: this was the last. */
    next: number | null;
}

type Raw = Record<string, unknown>;
const isRow = (value: unknown): value is Raw => value !== null && typeof value === "object";
const text = (value: unknown): string => (typeof value === "string" ? value : "");

function decidedBy(value: unknown): Decision["by"] {
    if (!isRow(value)) return null;
    if (value.kind === "ai") return { app: text(value.app) || null };
    return value.kind === "person" && text(value.name) ? { name: text(value.name) } : null;
}

export function toDecisionPage(answer: unknown): DecisionPage {
    if (!isRow(answer) || !Array.isArray(answer.items)) throw new Error("not a list of decisions");
    return {
        rows: answer.items.flatMap((row: unknown): Decision[] => {
            if (!isRow(row) || typeof row.noteId !== "number") return [];
            return [
                {
                    noteId: String(row.noteId),
                    kind: row.noteType === "task" ? "task" : "personal",
                    title: text(row.title),
                    why: text(row.why),
                    at: Date.parse(text(row.date)) || 0,
                    by: decidedBy(row.decidedBy),
                    projectName: text(row.projectName),
                    replaced: isRow(row.replacedBy),
                },
            ];
        }),
        next: typeof answer.nextOffset === "number" ? answer.nextOffset : null,
    };
}

/** A decision added meanwhile moves the pages: a row can come twice. */
export function joinRows(rows: Decision[], more: Decision[]): Decision[] {
    const here = new Set(rows.map(({ kind, noteId }) => `${kind}:${noteId}`));
    return [...rows, ...more.filter(({ kind, noteId }) => !here.has(`${kind}:${noteId}`))];
}

const KEPT = "decisions";

interface Store {
    taskPage(key: string): Promise<{ at: number; value: unknown } | null>;
    putTaskPage(key: string, at: number, value: unknown): Promise<unknown>;
}

export function createDecisions({
    store,
    api,
    teamId,
    now,
    onError,
}: {
    store: Store;
    /** Null where there is no server: what the device has is all. */
    api: Pick<Api, "get"> | null;
    teamId: string;
    now: () => number;
    onError: (error: unknown) => void;
}) {
    /** The first page of the last time. */
    const kept = async () => ((await store.taskPage(KEPT))?.value as DecisionPage) ?? null;
    return {
        kept,
        async read(offset = 0): Promise<DecisionPage> {
            if (!api) return (await kept()) ?? { rows: [], next: null };
            const page = toDecisionPage(
                await api.get<unknown>("/api/v2/note/decisions/", {
                    team_id: teamId,
                    // Also what an AI app decided, not only people.
                    view: "all",
                    offset: String(offset),
                })
            );
            // That the device cannot keep it is no reason to hide it.
            if (!offset) await store.putTaskPage(KEPT, now(), page).catch(onError);
            return page;
        },
    };
}

export type Decisions = ReturnType<typeof createDecisions>;
