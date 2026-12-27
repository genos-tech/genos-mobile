/**
 * Whether a task of nearly the same name is there already, for the quiet line in quick capture. The
 * server compares words and names one task at most. While it does not offer this, nothing shows and
 * no title is sent. Whatever goes wrong here is silent: the line only ever helps.
 */
import type { Api } from "./api";
import { type Status, statusOf } from "./task-server";

const PATH = "/api/v2/task/titleHint/";
const SWITCH = "/api/v2/runtime-config/";
/** As long as the web app: a letter or two says nothing. */
const FEWEST = 3;
/** The switch is asked for again after this, so that one turned on is seen without a restart. */
const SWITCH_MS = 10 * 60_000;

export interface SimilarTask {
    id: string;
    displayId: string;
    title: string;
    status: Status;
    isMilestone: boolean;
}

export type TitleHint = ReturnType<typeof createTitleHint>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");

function similarOf(answer: { task?: unknown } | null): SimilarTask | null {
    const task = answer?.task;
    if (!task || typeof task !== "object") return null;
    const { taskId, displayId, title, status, isMilestone } = task as Record<string, unknown>;
    const id = typeof taskId === "number" ? String(taskId) : text(taskId);
    if (!id || !text(title)) return null;
    return {
        id,
        displayId: text(displayId),
        title: text(title),
        status: statusOf(status),
        isMilestone: isMilestone === true,
    };
}

/** `api` is null in a build with no servers. */
export function createTitleHint(api: Api | null, now = Date.now) {
    let offered: { at: number; on: Promise<boolean> } | null = null;

    function isOn(from: Api): Promise<boolean> {
        if (offered && now() - offered.at < SWITCH_MS) return offered.on;
        const mine = {
            at: now(),
            on: from
                .get<Record<string, unknown> | null>(SWITCH)
                .then((config) => config?.task_title_hint === true),
        };
        offered = mine;
        // No answer is not kept: the next title asks again.
        mine.on.catch(() => {
            if (offered === mine) offered = null;
        });
        return mine.on;
    }

    return {
        /** Null when there is none, and when it is not known. Never rejects. */
        async find(projectId: number, title: string): Promise<SimilarTask | null> {
            if (!api || title.length < FEWEST) return null;
            try {
                if (!(await isOn(api))) return null;
                return similarOf(await api.post(PATH, { projectId, title }));
            } catch {
                return null;
            }
        },
    };
}
