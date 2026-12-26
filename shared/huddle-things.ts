/**
 * The tasks and notes that people put on a call, for everybody in it to open. The call keeps ids
 * only: each person's app reads the title with that person's own access, as the web app does.
 */
import { type Api, ApiError } from "./api";
import { loadNoteCopy } from "./kept-notes";
import type { NoteKind } from "./links";

/** As the server names them: `noteType` is 1 for one's own or a shared note, 2 a task's, 3 a chat's. */
export type Thing =
    | { kind: "task"; id: number; projectId: number }
    | { kind: "note"; id: number; noteType: 1 | 2 | 3 };

export type SharedThing = Thing & { sharedBy: string };

const NOTE_KINDS = { 1: "personal", 2: "task", 3: "chat" } as const satisfies Record<
    number,
    NoteKind
>;
export const noteKindOf = (thing: Thing & { kind: "note" }): NoteKind =>
    NOTE_KINDS[thing.noteType];

/** A note by the kind that the app calls it. */
export const noteThing = (kind: NoteKind, id: string): Thing => ({
    kind: "note",
    id: Number(id),
    noteType: kind === "personal" ? 1 : kind === "task" ? 2 : 3,
});

export const thingKey = (thing: Thing): string =>
    thing.kind === "task" ? `task:${thing.id}` : `note:${thing.noteType}:${thing.id}`;

/** Newest first, as the server has them. What this version does not know is left out. */
export function readThings(answer: unknown): SharedThing[] {
    const items = (answer as { items?: unknown } | null)?.items;
    if (!Array.isArray(items)) return [];
    return items.flatMap((item: Record<string, unknown> | null): SharedThing[] => {
        const { id, projectId, noteType, sharedBy } = item ?? {};
        if (typeof id !== "number" || typeof sharedBy !== "string") return [];
        if (item?.kind === "task" && typeof projectId === "number") {
            return [{ kind: "task", id, projectId, sharedBy }];
        }
        if (item?.kind === "note" && (noteType === 1 || noteType === 2 || noteType === 3)) {
            return [{ kind: "note", id, noteType, sharedBy }];
        }
        return [];
    });
}

/** Its title, or null when this person cannot open it or it is gone. Throws without an answer. */
export async function titleOfThing(
    api: Pick<Api, "get">,
    { teamId, userId }: { teamId: string; userId: string },
    thing: Thing
): Promise<string | null> {
    const id = String(thing.id);
    if (thing.kind === "task") {
        const answer = await api.get<{ cards?: { title?: unknown }[] } | null>(
            "/api/v3/tasks/cards/",
            { ids: id }
        );
        // One that cannot be opened is left out.
        const card = answer?.cards?.[0];
        return card ? String(card.title ?? "") : null;
    }
    try {
        return (await loadNoteCopy(api as Api, teamId, userId, noteKindOf(thing), id)).title;
    } catch (error) {
        const no = error instanceof ApiError && ["not-found", "forbidden"].includes(error.kind);
        if (no) return null;
        throw error;
    }
}
