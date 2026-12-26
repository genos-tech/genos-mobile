/**
 * What the person starred on the web: notes and note folders, milestones and projects. Kept on the
 * device, so they are listed without a connection too.
 */
import { type Api, ApiError, type PatchApi } from "./api";
import type { Found } from "./find";
import { createTurns } from "./in-turn";
import type { NoteKind } from "./links";
import { STATUSES, type Status } from "./task-server";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => value !== null && typeof value === "object";
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (value: unknown): string =>
    typeof value === "string" ? value : typeof value === "number" ? String(value) : "";

/** The answers of the three routes, in the order they are listed. */
export function readFavorites(notes: unknown, milestones: unknown, settings: unknown): Found[] {
    const note = (list: unknown, noteKind: NoteKind): Found[] =>
        rows(list).flatMap((row): Found[] => {
            const id = text(row.noteId);
            const place = [text(row.displayId), text(row.taskTitle)].filter(Boolean).join(" ");
            return id
                ? [{ kind: "note", id, noteKind, title: text(row.title).trim(), place }]
                : [];
        });
    const all = isRow(notes) ? notes : {};
    const folders = rows(all.folders).flatMap((row): Found[] => {
        const id = text(row.folderId);
        const { scope, isExternal } = row;
        // One that another team shared is not in the phone's lists.
        if (!id || isExternal === true || (scope !== "personal" && scope !== "team")) return [];
        const section = scope === "team" ? "team" : "mine";
        return [{ kind: "folder", id, section, title: text(row.name) }];
    });
    const starred = rows(isRow(milestones) ? milestones.favorites : null).flatMap(
        (row): Found[] => {
            const id = text(row.taskId);
            return id
                ? [
                      {
                          kind: "task",
                          id,
                          displayId: text(row.displayId),
                          title: text(row.title),
                          status: STATUSES.includes(row.status as Status)
                              ? (row.status as Status)
                              : null,
                          milestone: true,
                          project: text(row.projectName),
                      },
                  ]
                : [];
        }
    );
    const ui = isRow(settings) && isRow(settings.ui_settings) ? settings.ui_settings : {};
    const ids = Array.isArray(ui.favoriteProjectIds) ? ui.favoriteProjectIds : [];
    // Their names are those of the person's projects.
    const projects = [...new Set(ids.filter((id) => Number.isInteger(id)))].map(
        (id): Found => ({ kind: "project", id: String(id), title: "" })
    );
    return [
        ...projects,
        ...starred,
        ...folders,
        ...note(all.personalNotes, "personal"),
        ...note(all.taskNotes, "task"),
        ...note(all.chatNotes, "chat"),
    ];
}

export async function loadFavorites(api: Api, teamId: string, userId: string): Promise<Found[]> {
    const [notes, milestones, settings] = await Promise.all([
        api.get<unknown>("/api/v2/note/favorite/meta/", { team_id: teamId, user_id: userId }),
        api.get<unknown>("/api/v2/milestone/favorite/list/", { team_id: teamId }),
        api.get<unknown>("/api/v2/user/preferences/ui-settings/"),
    ]);
    return readFavorites(notes, milestones, settings);
}

const SETTINGS = "/api/v2/user/preferences/ui-settings/";
const MILESTONE = "/api/v2/milestone/favorite/";

/** Starring a milestone or a project, as the web app does it. Asking again is safe. */
export function createStars({ api, teamId }: { api: PatchApi | null; teamId: string }) {
    const turns = createTurns();
    const server = () => {
        if (!api) throw new ApiError("offline");
        return api;
    };
    return {
        milestone(milestoneId: number, on: boolean): Promise<void> {
            return turns(`milestone:${milestoneId}`, async () => {
                if (on) {
                    const body = { team_id: teamId, milestone_id: milestoneId };
                    return void (await server().post(MILESTONE, body));
                }
                await server()
                    .delete(MILESTONE, { milestone_id: String(milestoneId) })
                    .catch((error: unknown) => {
                        // There is no star to take away: that is what was asked for.
                        const { kind, fromApi } = error as Partial<ApiError>;
                        if (!(fromApi && kind === "not-found")) throw error;
                    });
            });
        },

        /**
         * The starred projects are one list among the person's settings. It is read just before
         * it is written, so that a star set on the web stays. One change at a time.
         */
        project(id: number, on: boolean): Promise<void> {
            return turns("projects", async () => {
                const answer = await server().get<unknown>(SETTINGS);
                // A list that could not be read must not be written over.
                const settings = isRow(answer) ? answer.ui_settings : null;
                if (!isRow(settings)) throw new ApiError("server");
                const kept = settings.favoriteProjectIds;
                const ids = Array.isArray(kept) ? kept.filter((one) => Number.isInteger(one)) : [];
                if (ids.includes(id) === on) return;
                const next = on ? [...ids, id] : ids.filter((one) => one !== id);
                // Null takes the setting away: nothing starred.
                await server().patch(SETTINGS, {
                    favoriteProjectIds: next.length ? next : null,
                });
            });
        },
    };
}

export type Stars = ReturnType<typeof createStars>;

export interface FavoriteStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

const MARK = "favorites";

export function createFavorites({
    store,
    load,
    onError = () => {},
}: {
    store: FavoriteStore;
    /** Null in a build with no servers. */
    load: (() => Promise<Found[]>) | null;
    onError?: (error: unknown) => void;
}) {
    let items: Found[] = [];
    let opening: Promise<void> | null = null;
    let running: Promise<void> | null = null;
    let wanted = false;
    let fresh = false;
    const listeners = new Set<() => void>();
    const set = (next: Found[]) => {
        items = next;
        listeners.forEach((listener) => listener());
    };

    const open = () =>
        (opening ??= store
            .mark(MARK)
            .then((kept) => {
                if (kept && !fresh) set(JSON.parse(kept) as Found[]);
            })
            .catch(onError));

    async function ask() {
        await open();
        if (!load) return;
        try {
            const next = await load();
            fresh = true;
            if (JSON.stringify(next) !== JSON.stringify(items)) set(next);
            await store.setMark(MARK, JSON.stringify(next));
        } catch (error) {
            // Those of the device stay.
            onError(error);
        }
    }

    return {
        get: () => items,
        open,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /**
         * One request of each at a time. Asked while one is on its way, such as right after a
         * star was set, it is asked once more after it.
         */
        refresh(): Promise<void> {
            wanted = true;
            return (running ??= (async () => {
                while (wanted) {
                    wanted = false;
                    await ask();
                }
                running = null;
            })());
        },
    };
}

export type Favorites = ReturnType<typeof createFavorites>;
