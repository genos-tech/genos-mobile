/** Opens a link in the team it is about, and changes to that team first if another one is open. */
import { openData, whenStarted } from "@/features/data/data";
import { api, session } from "@/features/session/session";
import { working } from "@/features/working/working";
import { openScreen } from "@/features/links/open-screen";
import { log } from "@/platform/log";
import type { AppLink } from "@shared/links";
import { isOpen } from "@shared/session";

import { isChanging, whenSettled } from "./change-team";
import { changeOrSay } from "./say-change";
import { mayBeElsewhere, otherTeamOf } from "./team-of-link";

interface How {
    /** The team that a notification says it is about. */
    named?: unknown;
    /** It is on the screen already: only another team changes that. */
    shown?: boolean;
}

const openNow = () => {
    const { state } = session;
    return state.status === "signed-in" && isOpen(state.account) ? state.account : null;
};

async function follow(link: AppLink, how: How): Promise<void> {
    // What is opened while the team changes would go with its screens.
    await whenSettled();
    await whenStarted();
    const account = openNow();
    if (!account) return;
    const data = openData();
    if (data) {
        const find = () =>
            otherTeamOf({ link, named: how.named, here: account.teamId, data, api });
        // The server may have to say which team it is about.
        const asks = !how.named && mayBeElsewhere(link, data);
        const other = await (asks ? working("working", find) : find());
        const now = openNow();
        // Signed out meanwhile, and maybe someone else is there.
        if (now?.userId !== account.userId) return;
        // The person changed the team by hand meanwhile.
        if (now.teamId !== account.teamId) return follow(link, { named: how.named });
        if (other) {
            const name = data.teams.get()?.find((team) => team.id === other)?.name ?? "";
            const result = await changeOrSay(data.teams, other, name);
            // Another change came in between.
            if (result === "busy") return follow(link, { named: how.named });
            if (result === "changed") openScreen(link);
            return;
        }
    }
    if (!how.shown) openScreen(link);
}

export function openInItsTeam(link: AppLink, how: How = {}): void {
    follow(link, how).catch((error: unknown) =>
        log.warn("link.not_followed", { name: (error as Error).name })
    );
}

/** Whether it takes care of the link. False: the link can open at once, where the app is. */
export function followed(link: AppLink): boolean {
    const data = openData();
    // An invitation waits too: a screen that opens while the team changes goes with the others.
    if (isChanging() || link.screen === "invitation" || (data && mayBeElsewhere(link, data))) {
        openInItsTeam(link);
        return true;
    }
    // The app has just started: which teams there are is not known yet.
    if (!data) openInItsTeam(link, { shown: true });
    return false;
}
