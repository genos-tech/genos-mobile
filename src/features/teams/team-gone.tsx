import { useEffect } from "react";

import { checkAccount } from "@/features/session/check-account";

import { useTeams } from "./use-teams";

/** Goes to another team when the open one is no longer among the person's. It draws nothing. */
export function TeamGone() {
    const { teams, open } = useTeams();
    const gone = teams !== null && !open;
    useEffect(() => {
        if (gone) void checkAccount();
    }, [gone]);
    return null;
}
