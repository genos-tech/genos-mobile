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

/** The dashboard of all tasks, on its first tab. */
export const dashboardPage = (reader: Reader): string =>
    withReader("tasks", reader, "&view=today");

/** The tasks of a project as a board. */
export const boardPage = (projectId: number, reader: Reader): string =>
    withReader(`tasks/project/${projectId}`, reader, "&view=board");

/** A project with its menu: statuses, tags, fields, import and archive. */
export const projectPage = (projectId: number, reader: Reader): string =>
    withReader(`tasks/project/${projectId}`, reader);
