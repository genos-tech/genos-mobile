/**
 * A file the server has no room for (MIP-4251). Unlike a file that is too large, a smaller one
 * does not help: the person's storage by plan is full, deleted files still take it up, or the
 * server's own disk is full.
 */
import { ApiError } from "./api";

export type NoRoom = "full" | "deleted" | "server";

/** genos-api's names: `category` of a 413, `code` of a 507. */
const NAMES: Record<string, NoRoom> = {
    upload_storage: "full",
    upload_storage_deleted: "deleted",
    storage_full: "server",
};

/** The name in an answer's body that says there is no room, or undefined for anything else. */
export function noRoomName(status: number, body: unknown): string | undefined {
    const { category, code } = (body ?? {}) as { category?: unknown; code?: unknown };
    const name = status === 413 ? category : status === 507 ? code : undefined;
    return typeof name === "string" && Object.hasOwn(NAMES, name) ? name : undefined;
}

export const noRoomIn = (status: number, body: unknown): NoRoom | null =>
    NAMES[noRoomName(status, body) ?? ""] ?? null;

/** The same for a request that was refused. */
export const noRoomOf = (error: unknown): NoRoom | null =>
    error instanceof ApiError ? (NAMES[error.code ?? ""] ?? null) : null;
