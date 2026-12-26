/** The people of the team, from the phone's own copy first and then as the server has them now. */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { retryData, useDataState } from "@/features/data/data";
import { log } from "@/platform/log";
import type { TeamPerson } from "@shared/profile-pictures";
import { roleIn, type TeamRole } from "@shared/team-roles";
import type { Team } from "@shared/teams";

const never = () => () => {};
const NOBODY: ReadonlyMap<string, TeamPerson> = new Map();

/** "failed": the server could not be asked, so what is shown is what was kept. */
export type Asked = "asking" | "ready" | "gone" | "failed";

const failed = (error: unknown): Asked => {
    log.warn("people.failed", { name: (error as Error).name });
    return "failed";
};

/** Asks once when the page opens, and again with `retry`. */
function useAsk(ask: (() => Promise<Asked>) | null) {
    const [state, setState] = useState<Asked>("asking");
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!ask) return;
        let over = false;
        ask()
            .catch(failed)
            .then((next) => {
                if (!over) setState(next);
            });
        return () => void (over = true);
    }, [ask, attempt]);
    const retry = useCallback(() => {
        if (!ask) return retryData();
        setState("asking");
        setAttempt((n) => n + 1);
    }, [ask]);
    return { state, retry };
}

const usePeople = () => {
    const state = useDataState();
    return {
        people: state.status === "ready" ? state.data.profilePictures : null,
        groups: state.status === "ready" ? state.data.mentionGroups : null,
        teams: state.status === "ready" ? state.data.teamProfiles : null,
        broken: state.status === "failed",
    };
};

export function usePerson(userId: string) {
    const { people, broken } = usePeople();
    const person = useSyncExternalStore(
        people?.subscribe ?? never,
        () => people?.person(userId) ?? null
    );
    const ask = useCallback(() => people!.loadPerson(userId), [people, userId]);
    const { state, retry } = useAsk(people && ask);
    return { person, state: broken ? "failed" : state, retry };
}

/** Everyone of the team, by their id. */
export function useTeamPeople(): ReadonlyMap<string, TeamPerson> {
    const { people } = usePeople();
    return useSyncExternalStore(people?.subscribe ?? never, () => people?.all() ?? NOBODY);
}

/** The ids of a mention group's people, or null while they are not known. */
export function useGroupPeople(id: string) {
    const { groups, people, broken } = usePeople();
    const [ids, setIds] = useState<string[] | null>(null);
    const ask = useCallback(async (): Promise<Asked> => {
        const kept = await groups!.kept(id).catch(() => null);
        if (kept) setIds(kept);
        const answer = await groups!.load(id);
        if (answer === "gone") return "gone";
        if (!answer) return "ready";
        setIds(answer);
        // Somebody new is in the group and not in the kept list of the team. The others are shown
        // all the same, also when that list does not come.
        const all = people!.all();
        if (answer.some((one) => !all.has(one))) await people!.load();
        return "ready";
    }, [groups, people, id]);
    const { state, retry } = useAsk(groups && people && ask);
    return { ids, state: broken ? "failed" : state, retry };
}

/** The team that is open, and its people as they are now. */
export function useTeam() {
    const { teams, people, broken } = usePeople();
    const team = useSyncExternalStore(teams?.subscribe ?? never, () => teams?.team() ?? null);
    const ask = useCallback(async (): Promise<Asked> => {
        await teams!.open().catch(() => {});
        await Promise.all([teams!.load(), people!.load()]);
        return "ready";
    }, [teams, people]);
    const { state, retry } = useAsk(teams && people && ask);
    return { team, state: broken ? "failed" : state, retry };
}

/** What the person themselves may do in the team that is open. Null while it is not known. */
export function useMyRole(team: Team | null, me: string): TeamRole | null {
    const mine = useTeamPeople().get(me);
    return team && !team.guest && mine && !mine.team ? roleIn(team, mine) : null;
}
