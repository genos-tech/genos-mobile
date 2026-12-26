import { hasCopy, openData, whenStarted } from "@/features/data/data";
import { changeTeam, whenSettled } from "@/features/teams/change-team";
import { isOpen } from "@shared/session";
import { myTeams } from "@shared/teams";

import { api, session } from "./session";

/**
 * When the server says that the person is no longer in the team the app shows, another of their
 * teams opens: a sign-out would delete what is not sent there. Who is in none is signed out. An
 * account that is gone needs no more than the question: the refused answer ends the session.
 */
export async function checkAccount(): Promise<void> {
    if (!api) return;
    await whenSettled();
    const asked = session.state;
    const teams = await myTeams(api).catch(() => null);
    if (!teams || asked.status !== "signed-in" || session.state !== asked) return;
    const { account } = asked;
    if (teams.some((team) => team.id === account.teamId)) return;
    if (!teams.length || !isOpen(account)) return session.signOut();
    // One that is on this phone opens at once, and what waits in it is seen again.
    const next = teams.find((team) => hasCopy(account, team.id)) ?? teams[0]!;
    await whenStarted();
    // Whatever comes of it, nobody is signed out for it: the next start of the app asks again.
    const data = openData();
    if (data) await changeTeam(data.teams, next.id);
}
