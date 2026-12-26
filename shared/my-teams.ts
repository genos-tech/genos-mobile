/** The teams a person is in, as the server said last. Kept on the device with each team's data. */
import type { Team } from "./teams";

const KEY = "my-teams";

export type MyTeams = ReturnType<typeof createMyTeams>;

export function createMyTeams({
    store,
    load,
    known = null,
    onList = () => {},
    onError = () => {},
}: {
    store: {
        mark(key: string): Promise<string | null>;
        setMark(key: string, value: string): Promise<void>;
    };
    /** Null where there is nobody to ask. */
    load: (() => Promise<Team[]>) | null;
    /** As the team that was open before knew them: newer than what is kept with this one. */
    known?: Team[] | null;
    /** Each time the server said them. */
    onList?: (teams: Team[]) => void;
    onError?: (error: unknown) => void;
}) {
    let teams = known;
    let asking: Promise<Team[]> | null = null;
    let stopped = false;
    const listeners = new Set<() => void>();

    function set(next: Team[]) {
        if (JSON.stringify(next) === JSON.stringify(teams)) return;
        teams = next;
        listeners.forEach((listener) => listener());
    }

    async function ask(from: () => Promise<Team[]>): Promise<Team[]> {
        const answer = await from();
        // Someone who is signed in and opened a team is in one: an empty list is not believed.
        if (stopped || !answer.length) return teams ?? [];
        set(answer);
        onList(answer);
        await store.setMark(KEY, JSON.stringify(answer)).catch(onError);
        return answer;
    }

    return {
        /** Null while they are not known. */
        get: (): Team[] | null => teams,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        async open() {
            const kept = await store.mark(KEY);
            if (!teams && kept) set(JSON.parse(kept) as Team[]);
            // Or a start without a connection would not know the way to the others.
            const given = known && JSON.stringify(known);
            if (given && given !== kept) await store.setMark(KEY, given).catch(onError);
        },

        /** Asks the server. Rejects without an answer; what is known stays. */
        refresh(): Promise<Team[]> {
            if (!load) return Promise.resolve(teams ?? []);
            asking ??= ask(load).finally(() => {
                asking = null;
            });
            return asking;
        },

        stop() {
            stopped = true;
        },
    };
}

/**
 * What stands for a team without a picture: its first letter, and two where another team of the
 * person starts with the same one.
 */
export function teamLetters(name: string, all: readonly { name: string }[] = []): string {
    const signs = (text: string) => [...text.trim()].map((sign) => sign.toLocaleUpperCase());
    const mine = signs(name);
    const alike = all.filter((team) => signs(team.name)[0] === mine[0]).length > 1;
    if (!alike) return mine[0] ?? "";
    const second = name.trim().split(/\s+/)[1];
    return `${mine[0]}${(second ? signs(second)[0] : mine[1]) ?? ""}`;
}
