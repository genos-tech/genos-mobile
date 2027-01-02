/**
 * What is worth having before it is first opened, fetched once the app is up to date: the chats
 * that are not on the device yet, newest first, then the person's tasks, the projects' task lists
 * and the pages of their own open tasks, then the notes, then the pictures at the end of the chats
 * on top of the list. One thing at a time, so what the person asks for is not kept
 * waiting behind it. A chat or a page that is here already is left as it is: the rounds keep the
 * chats right, and a page is asked for again when it is opened.
 */
import { ApiError } from "./api";
import { readBody } from "./body";
import type { Message } from "./messages";
import type { Project } from "./projects";
import type { TaskRow, TaskServer } from "./task-server";
import { KEEP_TASKS, type TaskStore } from "./tasks";

/** As many chats as are fetched before they are opened, in the order of the list. */
export const MOST_CHATS = 100;
export const MOST_PROJECTS = 20;
/** Of the person's own open tasks, the first this many. */
export const MOST_TASKS = 30;
/** The lists of tasks and projects are not asked for again sooner than this. */
const FRESH_MS = 10 * 60_000;
/** The pictures: of this many chats from the top of the list, of their last messages, in all. */
export const PICTURE_CHATS = 15;
const PICTURE_MESSAGES = 30;
export const MOST_PICTURES = 60;
/** And of the stored notes. */
export const MOST_NOTE_PICTURES = 30;
/** After this many in a row that did not come, the rest wait for the next connection. */
const MOST_MISSES = 3;

export interface AheadOptions {
    /** The chat list as it is now, in its order. */
    chats: () => { id: string }[];
    store: Omit<TaskStore, "removeTaskPage"> & {
        cursor(channelId: string, timeline: "threads"): Promise<string | null>;
        /** The newest messages of a chat, newest first. */
        page(channelId: string, before: null, limit: number): Promise<Message[]>;
    };
    /** Fetches a chat. Whether that worked. */
    catchUp: (channelId: string) => Promise<boolean>;
    /** Left out: no tasks are fetched. */
    tasks?: TaskServer;
    /**
     * The lists of notes, and the notes the person is likely to open. Says which pictures those
     * have.
     */
    notes?: () => Promise<string[] | void>;
    /** Left out: no pictures are fetched. It saves nothing over mobile data. */
    pictures?: (address: string) => Promise<boolean>;
    now?: () => number;
    onError?: (error: unknown) => void;
}

const NO_REFS = { note: "", chat: "", project: "" };

/** The still pictures of a message. */
const picturesOf = ({ body, deletedAt }: Message): string[] =>
    deletedAt
        ? []
        : readBody(body, NO_REFS).flatMap((block) =>
              block.kind === "media" && block.media === "image" ? [block.url] : []
          );

export type Ahead = ReturnType<typeof createAhead>;

export function createAhead(options: AheadOptions) {
    const { chats, store, catchUp, tasks, notes, pictures } = options;
    const { now = Date.now, onError = () => {} } = options;
    let running: Promise<void> | null = null;
    let stopped = false;

    async function fetchChats() {
        let misses = 0;
        for (const { id } of chats().slice(0, MOST_CHATS)) {
            if (stopped || misses >= MOST_MISSES) return;
            // The replies are fetched last: with their mark, all of the chat is here.
            if ((await store.cursor(id, "threads")) !== null) continue;
            misses = (await catchUp(id)) ? 0 : misses + 1;
        }
    }

    const put = (key: string, at: number, value: unknown) =>
        store.putTaskPage(
            key,
            at,
            value,
            key.startsWith("task:") ? { like: "task:", count: KEEP_TASKS } : undefined
        );

    /**
     * A screen may have kept a newer list, or a change to it, while this one was on its way:
     * that one stays.
     */
    async function putUnlessChanged(key: string, before: unknown, at: number, value: unknown) {
        if (JSON.stringify(await store.taskPage(key)) === JSON.stringify(before)) {
            await put(key, at, value);
        }
    }

    /** The person's tasks and projects, asked for again when the copy is not of just now. */
    async function lists(from: TaskServer) {
        const [mine, projects] = await Promise.all(
            ["mine", "projects"].map((key) => store.taskPage(key))
        );
        if (mine && projects && now() - mine.at < FRESH_MS) {
            return { mine: mine.value as TaskRow[], projects: projects.value as Project[] };
        }
        // The server is asked for the projects with the tasks.
        const at = now();
        const rows = await from.mine();
        const listed = await (from.known() ?? from.projects());
        // The counts are asked for by the list of projects itself: the last ones stay until then.
        const before = new Map(
            (projects?.value as Project[] | undefined)?.map((one) => [one.id, one])
        );
        const joined = listed.map((project) => {
            const was = before.get(project.id);
            return was?.open === undefined
                ? project
                : { ...project, open: was.open, late: was.late };
        });
        if (stopped) return null;
        await putUnlessChanged("mine", mine, at, rows);
        await putUnlessChanged("projects", projects, at, joined);
        // Nothing stays of a project that this person is no longer in.
        await store.keepTaskPagesOf(joined.map((project) => project.id));
        return { mine: rows, projects: joined };
    }

    async function fetchTasks(from: TaskServer) {
        const listed = await lists(from);
        if (!listed) return;
        const wanted = [
            ...listed.projects
                .slice(0, MOST_PROJECTS)
                .map(({ id }) => ({ key: `project:${id}`, ask: () => from.project(id) })),
            ...listed.projects
                .slice(0, MOST_PROJECTS)
                .map(({ id }) => ({ key: `plan:${id}`, ask: () => from.plan(id) })),
            ...listed.mine
                .slice(0, MOST_TASKS)
                .map(({ id }) => ({ key: `task:${id}`, ask: () => from.task(id) })),
        ];
        let misses = 0;
        for (const { key, ask } of wanted) {
            if (stopped || misses >= MOST_MISSES) return;
            if (await store.taskPage(key)) continue;
            try {
                const at = now();
                const value = await ask();
                // Not after a sign-out, and not over what a screen has kept meanwhile.
                if (!stopped && !(await store.taskPage(key))) await put(key, at, value);
                misses = 0;
            } catch (error) {
                onError(error);
                // genos-api's own no is about this one only, not about the way to the server.
                if (!(error instanceof ApiError && error.fromApi)) misses += 1;
            }
        }
    }

    async function fetchPictures(fetch: (address: string) => Promise<boolean>, noted: string[]) {
        let left = MOST_PICTURES;
        let misses = 0;
        for (const { id } of chats().slice(0, PICTURE_CHATS)) {
            const newest = await store.page(id, null, PICTURE_MESSAGES);
            for (const address of newest.flatMap(picturesOf).slice(0, left)) {
                if (stopped || misses >= MOST_MISSES) return;
                left -= 1;
                // One that is here already is answered without the server.
                misses = (await fetch(address)) ? 0 : misses + 1;
            }
        }
        for (const address of noted.slice(0, MOST_NOTE_PICTURES)) {
            if (stopped || misses >= MOST_MISSES) return;
            misses = (await fetch(address)) ? 0 : misses + 1;
        }
    }

    async function fetchAll() {
        await fetchChats();
        // Tasks that do not come are no reason to leave the pictures.
        if (tasks && !stopped) await fetchTasks(tasks).catch(onError);
        const noted = notes && !stopped ? await notes().catch(onError) : undefined;
        if (pictures && !stopped) await fetchPictures(pictures, noted ?? []);
    }

    return {
        /** Never rejects. */
        run(): Promise<void> {
            running ??= fetchAll()
                .catch(onError)
                .finally(() => {
                    running = null;
                });
            return running;
        },

        stop() {
            stopped = true;
        },
    };
}
