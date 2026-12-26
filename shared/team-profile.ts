/** What a team's page shows besides its people. The device keeps what was last read. */
import { type Api, ApiError } from "./api";
import type { MentionGroupsStore } from "./mention-group";
import { myTeams, type Team } from "./teams";

export type TeamProfiles = ReturnType<typeof createTeamProfiles>;

export function createTeamProfiles(options: {
    store: MentionGroupsStore;
    /** Null in a build with no servers. */
    api: Api | null;
    teamId: string;
}) {
    const { store, api, teamId } = options;
    const key = `team-profile:${teamId}`;
    return {
        async kept(): Promise<Team | null> {
            const kept = await store.mark(key);
            return kept ? (JSON.parse(kept) as Team) : null;
        },

        /** Null in a build with no servers. Fails when the person is in the team no more. */
        async load(): Promise<Team | null> {
            if (!api) return null;
            const team = (await myTeams(api)).find((one) => one.id === teamId);
            if (!team) throw new ApiError("not-found");
            await store.setMark(key, JSON.stringify(team));
            return team;
        },
    };
}
