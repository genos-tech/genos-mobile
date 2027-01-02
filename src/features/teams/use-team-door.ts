import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";

import { api, session } from "@/features/session/session";
import { testDoor } from "@/features/session/test-session";
import { useMessages } from "@/i18n";
import { random } from "@/platform/browser";
import { log } from "@/platform/log";
import { apiUntil } from "@shared/api";
import type { Account } from "@shared/session";
import { createTeamDoor, type JoinRequest, type TeamDoor } from "@shared/team-door";

const isStill = (userId: string): boolean => {
    const { state } = session;
    return state.status === "signed-in" && state.account.userId === userId;
};

/** For this person only: nothing that began for them goes on for whoever signs in next. */
function doorOf(userId: string, name: string, language: string): TeamDoor | null {
    if (!api) return testDoor();
    const mine = apiUntil(api, () => !isStill(userId));
    return createTeamDoor(
        mine,
        { userId, name },
        () => random.hex(4),
        () => language
    );
}

/** Null in a build that names no server. */
export function useTeamDoor(account: Account | null): TeamDoor | null {
    const { userId, name } = account ?? {};
    const { languageCode } = useMessages();
    return useMemo(
        () => (userId === undefined ? null : doorOf(userId, name ?? "", languageCode)),
        [userId, name, languageCode]
    );
}

/** The answer of a person can come at any time. They look at the screen that waits for it. */
const LOOK_MS = 20_000;

/** Again when the app comes back to the front, and every now and then while something waits. */
export function useLookAgain(look: () => void, waits: boolean): void {
    useEffect(() => {
        const back = AppState.addEventListener("change", (state) => {
            if (state === "active") look();
        });
        const timer = waits ? setInterval(look, LOOK_MS) : undefined;
        return () => {
            back.remove();
            clearInterval(timer);
        };
    }, [look, waits]);
}

export interface Requests {
    all: JoinRequest[];
    look: () => void;
    /** Just asked for: it is there at once, also where the server cannot list them. */
    add: (request: JoinRequest) => void;
}

/** What the person asked for, and what became of it. `door`: null while it is not needed. */
export function useJoinRequests(door: TeamDoor | null): Requests {
    const [all, setAll] = useState<JoinRequest[]>([]);
    const look = useCallback(() => {
        door?.requests().then(
            (found) => {
                if (found) setAll(found);
            },
            // What is on the screen stays, and the next look tells.
            (error: unknown) => log.error("teams.requests", { name: (error as Error).name })
        );
    }, [door]);
    useEffect(look, [look]);
    const add = useCallback((request: JoinRequest) => {
        setAll((now) => [request, ...now.filter(({ teamId }) => teamId !== request.teamId)]);
    }, []);
    return { all, look, add };
}
