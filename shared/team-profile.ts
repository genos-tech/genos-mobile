/** What a team's page shows besides its people. The device keeps what was last read. */
import { type Api, ApiError } from "./api";
import type { MentionGroupsStore } from "./mention-group";
import { myTeams, type Team } from "./teams";

/** Who opens one page after another does not ask each time. */
const NOW_MS = 60 * 1000;

export type TeamProfiles = ReturnType<typeof createTeamProfiles>;

export function createTeamProfiles(options: {
    store: MentionGroupsStore;
    /** Null in a build with no servers. */
    api: Api | null;
    teamId: string;
    now?: () => number;
    onError?: (error: unknown) => void;
}) {
    const { store, api, teamId, now = Date.now, onError = () => {} } = options;
    const key = `team-profile:${teamId}`;
    const listeners = new Set<() => void>();
    let team: Team | null = null;
    let asked: number | null = null;
    /** What was changed here while an answer was on its way: that may be of the moment before. */
    let changed: Partial<Team> = {};
    let reading: Promise<void> | null = null;

    const publish = (next: Team) => {
        team = next;
        listeners.forEach((listener) => listener());
        return store.setMark(key, JSON.stringify(next));
    };

    async function read(from: Api) {
        changed = {};
        const found = (await myTeams(from)).find((one) => one.id === teamId);
        if (!found) throw new ApiError("not-found");
        asked = now();
        await publish({ ...found, ...changed });
    }

    return {
        /** The same one until something of it changes. Null while nothing is known. */
        team: (): Team | null => team,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** It, when it was read or changed here a moment ago: a server may remember what was. */
        recent: (): Team | null => (asked !== null && now() - asked < NOW_MS ? team : null),

        /** What was kept the last time. */
        async open(): Promise<void> {
            const kept = await store.mark(key);
            if (!kept || team) return;
            team = JSON.parse(kept) as Team;
            listeners.forEach((listener) => listener());
        },

        /** As it is now. Fails when the person is in the team no more. */
        async load(): Promise<void> {
            if (!api || (!reading && asked !== null && now() - asked < NOW_MS)) return;
            await (reading ??= read(api).finally(() => {
                reading = null;
            }));
        },

        /** Something of it was changed from here. Every screen shows it at once. */
        change(change: Partial<Team>) {
            changed = { ...changed, ...change };
            // The server says for a minute what it said before.
            asked = now();
            if (team) void publish({ ...team, ...change }).catch(onError);
        },
    };
}
