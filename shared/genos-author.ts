/** The name of what Genos itself writes. */
export const GENOS = "Genos";

/**
 * Whether Genos itself wrote a comment or a message: the note of a merge, the reason of a status.
 * The server keeps these with no author. A deleted account keeps its id, so nobody else has none.
 */
export const isGenosAuthor = (userId: string | null | undefined): boolean => !userId;
