/** What Genos does while it answers, in the few kinds the app has words for. */
import type { AskStep } from "./ask";

export type StepKind =
    | "search"
    | "web"
    | "tasks"
    | "chats"
    | "notes"
    | "todos"
    | "projects"
    | "people"
    | "calendar"
    | "pulls"
    | "change"
    | "other";

/** By the server's name of a tool, the first that fits. A tool this app does not know is "other". */
const KINDS: [RegExp, StepKind][] = [
    [
        /^(create|update|add|assign|delete|send|edit|restore|manage|approve|decline|favorite|comment)_/,
        "change",
    ],
    [/^search_web$/, "web"],
    [/^search_/, "search"],
    [/calendar|schedule/, "calendar"],
    [/todo/, "todos"],
    [/note/, "notes"],
    [/chat|unread|inbox|mention|comments$/, "chats"],
    [/_pr(_|$)/, "pulls"],
    [/member|user|workload|closers/, "people"],
    [/task|blockers|throughput/, "tasks"],
    [/project|milestone|sprint/, "projects"],
];

export const stepKind = (tool: string): StepKind =>
    KINDS.find(([pattern]) => pattern.test(tool))?.[1] ?? "other";

export interface StepLine {
    kind: StepKind;
    state: AskStep["state"];
}

/** One line for each kind, in the order they began: five opened tasks are one line. */
export function stepLines(steps: AskStep[]): StepLine[] {
    const lines = new Map<StepKind, StepLine>();
    for (const { tool, state } of steps) {
        const kind = stepKind(tool);
        const before = lines.get(kind)?.state;
        // One that worked is enough, and one that still runs says more than those before it.
        const now = before === "running" || state === "running" ? "running" : before;
        lines.set(kind, { kind, state: now === "running" || now === "done" ? now : state });
    }
    return [...lines.values()];
}
