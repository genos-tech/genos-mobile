import {
    type Grant,
    type RenewAnswer,
    type SecretStore,
    Session,
    SESSION_KEYS,
    type SessionServer,
    type OpenAccount,
} from "@shared/session";

export class MemoryStore implements SecretStore {
    values = new Map<string, string>();
    failing = new Set<string>();
    failingWrites = new Set<string>();
    get = async (key: string) => this.values.get(key) ?? null;
    set = async (key: string, value: string) => {
        if (this.failingWrites.has(key)) throw new Error("store refused");
        this.values.set(key, value);
    };
    delete = async (key: string) => {
        if (this.failing.has(key)) throw new Error("store refused");
        this.values.delete(key);
    };
}

/** A server that rotates the renewal token and ends the session when a used one comes back. */
export class FakeServer implements SessionServer {
    current = "r1";
    number = 1;
    renewals = 0;
    ended: string[] = [];
    mode: RenewAnswer["kind"] | "throws" = "renewed";
    /** Set to hold answers back until it is resolved. */
    gate: Promise<void> | null = null;

    renew = async (token: string): Promise<RenewAnswer> => {
        this.renewals += 1;
        await this.gate;
        if (this.mode === "throws") throw new Error("offline");
        if (this.mode !== "renewed") return { kind: this.mode };
        if (token !== this.current) return { kind: "ended" };
        this.number += 1;
        this.current = `r${this.number}`;
        return {
            kind: "renewed",
            tokens: {
                accessToken: `a${this.number}`,
                expiresIn: 300,
                renewalToken: this.current,
            },
        };
    };

    /** False while the server cannot be reached for a sign-out. */
    endAnswers = true;
    end = async (token: string) => {
        if (!this.endAnswers) return "unavailable" as const;
        this.ended.push(token);
        return "ended" as const;
    };
}

export const account: OpenAccount = {
    userId: "u1",
    teamId: "t1",
    name: "Sample",
    email: "sample@example.com",
};

export const grant: Grant = {
    accessToken: "a1",
    expiresIn: 300,
    renewalToken: "r1",
    account,
};

export function setup() {
    const store = new MemoryStore();
    const server = new FakeServer();
    const clock = { now: 1_000_000 };
    const session = new Session(store, server, () => clock.now);
    return { store, server, clock, session };
}

export const deferred = () => {
    let release!: () => void;
    const promise = new Promise<void>((resolve) => (release = resolve));
    return { promise, release };
};

export const storedToken = (store: MemoryStore) => store.values.get(SESSION_KEYS.renewalToken);
