import { myTeams } from "@shared/teams";

import { api, session } from "./session";

/**
 * Signs out when the server says that the person is no longer in the team the app shows. An
 * account that is gone needs no more than the question: the refused answer ends the session.
 */
export async function checkAccount(): Promise<void> {
    if (!api) return;
    const asked = session.state;
    const teams = await myTeams(api).catch(() => null);
    if (!teams || asked.status !== "signed-in" || session.state !== asked) return;
    if (!teams.some((team) => team.id === asked.account.teamId)) await session.signOut();
}
