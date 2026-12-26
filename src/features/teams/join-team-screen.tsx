import { useCallback, useState } from "react";

import { FormScreen } from "@/components/form-screen";
import { openData } from "@/features/data/data";
import { useSessionState } from "@/features/session/session";
import { markScreenOpened } from "@/platform/simulator-check";

import { useChangeTeam } from "./choose-team";
import { TeamEntry } from "./team-entry";
import { useJoinRequests, useLookAgain, useTeamDoor } from "./use-team-door";
import { useTeams } from "./use-teams";

/** For a person who is in a team already: the new one opens in its place. */
export function JoinTeamScreen() {
    const state = useSessionState();
    // The one it was opened for: the screen goes when the team changes.
    const [account] = useState(state.status === "signed-in" ? state.account : null);
    const door = useTeamDoor(account);
    const requests = useJoinRequests(door);
    const { teams } = useTeams();
    const change = useChangeTeam();
    const { look } = requests;
    const lookAgain = useCallback(() => {
        look();
        // Whoever was let in meanwhile finds the team in the list of teams.
        openData()
            ?.teams.refresh()
            .catch(() => {});
    }, [look]);
    useLookAgain(
        lookAgain,
        requests.all.some(({ state: what }) => what === "waiting")
    );
    return (
        <FormScreen onLayout={() => markScreenOpened("join-team")}>
            {door && account ? (
                <TeamEntry
                    door={door}
                    account={account}
                    teams={teams ?? []}
                    requests={requests}
                    onTeam={async (id) => {
                        const data = openData();
                        if (!data) return;
                        // An answer that is on its way may be from before the team was there.
                        await data.teams.refresh().catch(() => {});
                        await change(data.teams, id, "");
                    }}
                />
            ) : null}
        </FormScreen>
    );
}
