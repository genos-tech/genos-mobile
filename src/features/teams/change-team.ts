/**
 * Changes to another team of the same person. First every screen of the team that is open goes, so
 * that nothing of it can stand next to the other one's, and what was being typed is kept with it.
 * Then its data layer ends and the other one's starts, from the copy on the phone if there is one.
 */
import { useSyncExternalStore } from "react";

import { forgetUndo } from "@/components/undo";
import { hasCopy, leaveTeam, startData } from "@/features/data/data";
import { hideToast } from "@/features/safety/toast";
import { session } from "@/features/session/session";
import { log } from "@/platform/log";
import type { MyTeams } from "@shared/my-teams";
import { isOpen, type OpenAccount } from "@shared/session";
import type { Team } from "@shared/teams";

export type Changed =
    | "changed"
    /** Another change is on its way, or nobody is signed in any more: there is nothing to say. */
    | "busy"
    /** It was never opened on this phone, and the server cannot be reached. */
    | "offline"
    /** The person is not in it any more. */
    | "gone"
    /** The phone could not keep it. */
    | "failed";

let changing: Team | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};
function set(team: Team | null) {
    changing = team;
    listeners.forEach((listener) => listener());
}

/** The team that is being opened: then only its name is on the screen. */
export const useChangingTeam = (): Team | null => useSyncExternalStore(subscribe, () => changing);

/** Told by the screen that stands there meanwhile, once it is the only one, and when it goes. */
let onStage = { up: () => {}, down: () => {} };
export function changingScreenUp(): () => void {
    onStage.up();
    return () => onStage.down();
}

/** Longer than a screen ever takes. Nothing depends on it but that this ends. */
const LONGEST_STAGE_MS = 1_000;
const orAfter = (wait: Promise<void>) =>
    Promise.race([wait, new Promise<void>((resolve) => setTimeout(resolve, LONGEST_STAGE_MS))]);

/** The team, once it is sure that it can be opened. */
async function reach(teams: MyTeams, teamId: string, here: boolean): Promise<Team | Changed> {
    const known = teams.get()?.find((team) => team.id === teamId);
    if (known && here) return known;
    try {
        const answer = await teams.refresh();
        return answer.find((team) => team.id === teamId) ?? "gone";
    } catch {
        return "offline";
    }
}

let current: Promise<Changed> | null = null;

export const isChanging = (): boolean => current !== null;

/** Once no change is on its way. */
export async function whenSettled(): Promise<void> {
    while (current) await current.catch(() => {});
}

/** Ends the open team and starts the other one. False: that did not open, and nothing is open. */
async function swap(account: OpenAccount, teamId: string): Promise<boolean> {
    await leaveTeam();
    forgetUndo();
    hideToast();
    await session.changeTeam(teamId);
    const { state } = session;
    if (state.status !== "signed-in" || !isOpen(state.account)) return true;
    // Null too when the person signed out meanwhile: then there is nothing to go back to.
    return (await startData(state.account)) !== null || session.state.status !== "signed-in";
}

async function change(teams: MyTeams, account: OpenAccount, teamId: string): Promise<Changed> {
    const team = await reach(teams, teamId, hasCopy(account, teamId));
    if (typeof team === "string") return team;
    const up = new Promise<void>((resolve) => (onStage.up = resolve));
    const down = new Promise<void>((resolve) => (onStage.down = resolve));
    set(team);
    try {
        // The screens give what was typed to the data layer as they go.
        await orAfter(up);
        let result: Changed = "changed";
        try {
            if (!(await swap(account, teamId))) {
                log.error("team.not_opened");
                result = "failed";
                // The way to the other teams is only in one that is open.
                await swap(account, account.teamId);
            }
        } catch (error) {
            log.error("team.not_saved", { name: (error as Error).name });
            result = "failed";
            const { state } = session;
            if (state.status === "signed-in" && isOpen(state.account)) {
                await startData(state.account);
            }
        }
        set(null);
        await orAfter(down);
        return result;
    } finally {
        set(null);
    }
}

export async function changeTeam(teams: MyTeams, teamId: string): Promise<Changed> {
    const { state } = session;
    if (current || state.status !== "signed-in" || !isOpen(state.account)) return "busy";
    if (state.account.teamId === teamId) return "changed";
    const mine = change(teams, state.account, teamId).finally(() => {
        current = null;
    });
    current = mine;
    return mine;
}
