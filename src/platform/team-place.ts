/**
 * Where the data of one team is on this device. Each team has a database file and a folder for what
 * is not sent yet of its own, so nothing of one can turn up in another.
 *
 * The team that was open first is at home: its places have the names they had before the app could
 * hold several teams, so nothing moves on a phone with one team.
 */
import type { OpenAccount } from "@shared/session";

/** Null is the team that is at home, else the id of the team. */
export type TeamPlace = string | null;

const ID = /^[A-Za-z0-9-]{1,64}$/;

export function placeOf(
    { teamId, homeTeamId }: Pick<OpenAccount, "teamId" | "homeTeamId">,
    of = teamId
): TeamPlace {
    if (of === (homeTeamId ?? teamId)) return null;
    // It becomes part of a file's name.
    if (!ID.test(of)) throw new Error("not a team id");
    return of;
}

/** The team whose place it is. */
export const teamAt = (
    { teamId, homeTeamId }: Pick<OpenAccount, "teamId" | "homeTeamId">,
    place: TeamPlace
): string => place ?? homeTeamId ?? teamId;
