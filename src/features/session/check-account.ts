import { hasCopy, openData } from "@/features/data/data";
import { changeTeam } from "@/features/teams/change-team";
import { isOpen } from "@shared/session";
import { myTeams } from "@shared/teams";

import { api, session } from "./session";

/**
 * Signs out when the server says that the person is no longer in the team the app shows, or goes to
 * another of their teams that is on this phone: a sign-out would delete what is not sent there. An
 * account that is gone needs no more than the question: the refused answer ends the session.
 */
export async function checkAccount(): Promise<void> {
    if (!api) return;
    const asked = session.state;
    const teams = await myTeams(api).catch(() => null);
    if (!teams || asked.status !== "signed-in" || session.state !== asked) return;
    const { account } = asked;
    if (teams.some((team) => team.id === account.teamId)) return;
    const next = isOpen(account) ? teams.find((team) => hasCopy(account, team.id)) : undefined;
    const data = openData();
    if (next && data && (await changeTeam(data.teams, next.id)) === "changed") return;
    await session.signOut();
}
