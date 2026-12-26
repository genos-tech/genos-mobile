import { useSyncExternalStore } from "react";

import { useDataState } from "@/features/data/data";
import { useSessionState } from "@/features/session/session";
import { teamLetters } from "@shared/my-teams";
import type { Team } from "@shared/teams";

const never = () => () => {};

/** The person's teams, and the one that is open. Null while they are not known. */
export function useTeams(): { teams: Team[] | null; open: Team | null } {
    const state = useDataState();
    const session = useSessionState();
    const known = state.status === "ready" ? state.data.teams : null;
    const teams = useSyncExternalStore(known?.subscribe ?? never, () => known?.get() ?? null);
    const id = session.status === "signed-in" ? session.account.teamId : null;
    return { teams, open: teams?.find((team) => team.id === id) ?? null };
}

/** What the picture of a team needs. */
export const markOf = (team: Team, teams: Team[] | null) => ({
    kind: "team" as const,
    name: team.name,
    letters: teamLetters(team.name, teams ?? []),
    path: team.picture,
});
