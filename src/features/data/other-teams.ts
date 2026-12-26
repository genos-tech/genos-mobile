/**
 * The teams that have data on this phone and are not open. What was written in one of them and is
 * not sent yet goes out unseen, to the team it was written in. Nothing of them is shown but how
 * much waits.
 */
import { migrate, type NotSent, notSent } from "@/features/offline/store";
import { type databases, openDatabase, removeDatabase } from "@/platform/database";
import { deleteOutgoingOf } from "@/platform/outgoing-folder";
import { removeFaces } from "@/platform/push-faces";
import { teamAt, type TeamPlace } from "@/platform/team-place";
import type { OpenAccount } from "@shared/session";

export const PACE = {
    /** After a team opened: its own first requests come before this. */
    lookAfterMs: 3_000,
    /** How often it is looked whether all of a team is sent. */
    sentYetMs: 5_000,
};

/** The data layer of one team, as far as this needs it. */
interface Unseen {
    stop: () => Promise<void>;
    notSent: () => Promise<NotSent>;
}
interface AtWork {
    running: Unseen;
    timer: ReturnType<typeof setInterval>;
}

export function createOtherTeams(options: {
    /** The whole data layer of one team, without a screen. */
    start: (account: OpenAccount) => Promise<Unseen>;
    databases: typeof databases;
    onError: (error: unknown) => void;
}) {
    const { start, onError } = options;
    const atWork = new Map<TeamPlace, AtWork>();
    /** How many messages and notes are not sent, by team. */
    let left: ReadonlyMap<string, number> = new Map();
    const listeners = new Set<() => void>();
    /** One after another: a database has one connection. */
    let queue: Promise<unknown> = Promise.resolve();
    /** Goes up when what was asked for before is not wanted any more. */
    let turn = 0;
    let soon: ReturnType<typeof setTimeout> | undefined;

    const serial = <T>(work: () => Promise<T>): Promise<T> => {
        const next = queue.then(work, work);
        queue = next.catch(() => {});
        return next;
    };

    function tell(team: string, count: number) {
        if ((left.get(team) ?? 0) === count) return;
        const next = new Map(left);
        if (count) next.set(team, count);
        else next.delete(team);
        left = next;
        listeners.forEach((listener) => listener());
    }

    async function end(place: TeamPlace) {
        const one = atWork.get(place);
        if (!one) return;
        atWork.delete(place);
        clearInterval(one.timer);
        await one.running.stop().catch(onError);
    }

    /** Looks what waits in one team, and lets it send that. */
    async function look(account: OpenAccount, place: TeamPlace, wanted: () => boolean) {
        const team = teamAt(account, place);
        const database = await openDatabase(place);
        let waits = 0;
        try {
            await migrate(database);
            const found = await notSent(database);
            tell(team, found.written);
            waits = found.waiting;
        } finally {
            await database.close();
        }
        if (!waits || !wanted()) return;
        const running = await start({ ...account, teamId: team });
        const timer = setInterval(
            () => void serial(() => sentYet(team, place)).catch(onError),
            PACE.sentYetMs
        );
        atWork.set(place, { running, timer });
    }

    async function sentYet(team: string, place: TeamPlace) {
        const one = atWork.get(place);
        if (!one) return;
        const found = await one.running.notSent();
        tell(team, found.written);
        if (!found.waiting) await end(place);
    }

    return {
        get: () => left,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** Once a team is open: a moment later, every other one. */
        lookSoon(account: OpenAccount, open: TeamPlace) {
            clearTimeout(soon);
            const mine = ++turn;
            const wanted = () => mine === turn;
            soon = setTimeout(() => {
                for (const { place } of options.databases()) {
                    if (place === open) continue;
                    void serial(async () => {
                        if (wanted() && !atWork.has(place)) await look(account, place, wanted);
                    }).catch(onError);
                }
            }, PACE.lookAfterMs);
        },

        /** Before a team opens: nothing else may have its database. */
        async release(place: TeamPlace, account: OpenAccount) {
            clearTimeout(soon);
            turn += 1;
            await serial(() => end(place));
            tell(teamAt(account, place), 0);
        },

        /** Ends all of them. What waits stays on the device. */
        async stop() {
            clearTimeout(soon);
            turn += 1;
            await serial(async () => {
                for (const place of [...atWork.keys()]) await end(place);
            });
        },

        /** At a sign-out, when their databases are gone. */
        forget() {
            left = new Map();
            listeners.forEach((listener) => listener());
        },

        /**
         * Deletes what is here of teams the person is in no more. `teams`: those they are in, as
         * the server said. Whether there was any.
         */
        async keepOnly(account: OpenAccount, open: TeamPlace, teams: string[]): Promise<boolean> {
            const gone = options
                .databases()
                .map(({ place }) => place)
                .filter((place) => place !== open && !teams.includes(teamAt(account, place)));
            // The faces kept for notifications first: once a copy is gone, nothing says that its
            // team was left.
            if (gone.length) await removeFaces();
            for (const place of gone) {
                await serial(async () => {
                    await end(place);
                    deleteOutgoingOf(place);
                    await removeDatabase(place);
                });
                tell(teamAt(account, place), 0);
            }
            return gone.length > 0;
        },
    };
}
