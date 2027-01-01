/**
 * The pages of the web app that are shown inside this app, by path. Every one starts with `/app`:
 * only there does the web app take its token from the app and leave out its own navigation.
 * `bar=1` says that this app draws the page's title and actions in its own bar, so that the page
 * draws no header (`Bar` in `web-part.ts`).
 */
import type { NoteKind } from "./links";

export interface Reader {
    teamId: string;
    /** The language of the app, such as "ja". */
    language: string;
}

const withReader = (path: string, { teamId, language }: Reader, more = "") =>
    `/app/workspace/${path}?team=${encodeURIComponent(teamId)}` +
    `&lang=${encodeURIComponent(language)}&bar=1${more}`;

/** A note finds its task or chat by itself, so their places in the path stay 0. */
const NOTE_PATH: Record<NoteKind, string> = {
    personal: "notes/my/",
    task: "notes/task/project/0/task/0/note/",
    chat: "notes/chat/pm/0/thread/0/note/",
};

/** A note in its editor. The notes of the team are personal ones, too. */
export const notePage = (kind: NoteKind, id: string, reader: Reader): string =>
    withReader(NOTE_PATH[kind] + encodeURIComponent(id), reader);

/** The description of a task or a milestone in its editor, and nothing else of the task. */
export const descriptionPage = (projectId: number, taskId: string, reader: Reader): string =>
    withReader(
        `tasks/project/${projectId}/task/${encodeURIComponent(taskId)}`,
        reader,
        "&view=description"
    );

/** The settings, without what the phone or the app decides itself. */
export const settingsPage = (reader: Reader, tab?: string): string =>
    withReader("settings", reader, tab ? `&tab=${encodeURIComponent(tab)}` : "");

/**
 * Leaving teams and deleting the account, for who is in no team: the settings open only in one.
 */
export const accountPage = (language: string): string =>
    `/app/workspace/account?lang=${encodeURIComponent(language)}`;

/** The dashboard of all tasks, on its first tab. */
export const dashboardPage = (reader: Reader): string =>
    withReader("tasks", reader, "&view=today");

/** The tasks of a project as a board. */
export const boardPage = (projectId: number, reader: Reader): string =>
    withReader(`tasks/project/${projectId}`, reader, "&view=board");

/**
 * What only the web sets up of a project: statuses, tags, fields, import, the milestone graph and a
 * new project. A server older than this view shows the project's whole page, whose menu has them.
 */
export const projectSetupPage = (projectId: number, reader: Reader): string =>
    withReader(`tasks/project/${projectId}`, reader, "&view=setup");

/** The largest of the iPhone's ordinary text sizes; the ones past it are for accessibility. */
const LARGEST_ORDINARY = 1.353;

/**
 * How large a page of the web app draws its text, in percent of its own size, for the text size
 * set on the iPhone (`fontScale`). A note and a description are read and written in, so they
 * follow it all the way. The other pages are rows of controls, which only hold the ordinary sizes.
 */
export function textSizeFor(path: string, fontScale: number): number {
    const reading = path.startsWith("/app/workspace/notes/") || path.includes("view=description");
    return Math.round(100 * (reading ? fontScale : Math.min(fontScale, LARGEST_ORDINARY)));
}
