/** "Ask your AI app" from a task comment: the "AI app" name, and where each ask stands. */
import { appFamily, type ViaApp } from "./via-app";

/** No person has this id: the server's and the web's name for "AI app" in a comment. */
export const AI_APP_ID = "00000000-0000-4000-a000-0000000000a1";
export const AI_APP = { userId: AI_APP_ID, name: "AI app" };

/** What a comment keeps of a name: "AI app" is saved the same in every language. */
export const savedName = ({ userId, name }: { userId: string; name: string }) =>
    userId === AI_APP_ID ? AI_APP.name : name;

export interface AiAsk {
    id: number;
    commentId: number;
    askerName: string;
    mine: boolean;
    state: "waiting" | "seen" | "done" | "closed";
    seenAt: number | null;
    seenApp: ViaApp | null;
    doneAt: number | null;
    doneApp: ViaApp | null;
}

export interface TaskAsks {
    /** Off, or a server that predates it: no "AI app" row and no lines. */
    supported: boolean;
    asks: AiAsk[];
}

export type AskAction = "done" | "cancel" | "again";

export const NO_ASKS: TaskAsks = { supported: false, asks: [] };

const STATES: readonly unknown[] = ["waiting", "seen", "done", "closed"];

const time = (value: unknown): number | null => {
    const at = typeof value === "string" ? Date.parse(value) : NaN;
    return Number.isNaN(at) ? null : at;
};

export function readAsks(answer: unknown): TaskAsks {
    const { supported, asks } = (answer ?? {}) as { supported?: unknown; asks?: unknown };
    if (!Array.isArray(asks)) return NO_ASKS;
    return {
        supported: supported === true,
        asks: asks.flatMap((row: Record<string, unknown> | null) => {
            const { ask_id: id, comment_id: commentId, state } = row ?? {};
            if (typeof id !== "number" || typeof commentId !== "number") return [];
            if (!STATES.includes(state)) return [];
            return {
                id,
                commentId,
                askerName: typeof row!.asker_name === "string" ? row!.asker_name : "",
                mine: row!.mine === true,
                state: state as AiAsk["state"],
                seenAt: time(row!.seen_at),
                seenApp: appFamily(row!.seen_app) ?? null,
                doneAt: time(row!.done_at),
                doneApp: appFamily(row!.done_app) ?? null,
            };
        }),
    };
}

/** What the asker can do with it, in the order of the menu. */
export const askActions = (ask: Pick<AiAsk, "mine" | "state">): AskAction[] => {
    if (!ask.mine) return [];
    if (ask.state === "waiting") return ["cancel"];
    if (ask.state === "seen") return ["done", "cancel"];
    return ask.state === "done" ? ["again"] : [];
};

/** The "@AI app" of a body in the reader's language: for showing it, never for saving it. */
export function localAiName(body: unknown[], name: string): unknown[] {
    const walk = (node: unknown): unknown => {
        if (Array.isArray(node)) return node.map(walk);
        if (!node || typeof node !== "object") return node;
        const one = node as { type?: unknown; props?: { userId?: unknown } };
        if (one.type === "mention" && one.props?.userId === AI_APP_ID) {
            return { ...one, props: { ...one.props, userName: name } };
        }
        return Object.fromEntries(Object.entries(one).map(([key, value]) => [key, walk(value)]));
    };
    return walk(body) as unknown[];
}
