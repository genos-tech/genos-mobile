/**
 * The signed-in session of an app that keeps its own renewal token (the phone app; the web app
 * uses a cookie, but follows the same rules).
 *
 * The rules:
 * - The renewal token is only ever in the device's key store. The access token is only in memory.
 * - Only one renewal runs at a time. The server replaces the renewal token on every use, and a
 *   used one that comes back ends the session.
 * - "Offline" or "the server has trouble" never signs anyone out. Only the server saying the
 *   session is over does.
 * - Sign-out clears everything on the device, also when the server cannot be reached, and a
 *   clearing that was interrupted is finished at the next start.
 */
export interface SecretStore {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
}

export interface Account {
    userId: string;
    teamId: string;
    name: string;
}

export interface Tokens {
    accessToken: string;
    /** Lifetime of the access token in seconds, counted from now. */
    expiresIn: number;
    renewalToken: string;
}

/** What every way of signing in ends with. */
export interface Grant extends Tokens {
    account: Account;
}

export type RenewAnswer =
    | { kind: "renewed"; tokens: Tokens }
    /** The server says this session is over. */
    | { kind: "ended" }
    /** No network, a timeout or a server error: the session stays. */
    | { kind: "unavailable" };

/** The server's side of a session. */
export interface SessionServer {
    renew(renewalToken: string): Promise<RenewAnswer>;
    end(renewalToken: string): Promise<void>;
}

export type SessionState =
    | { status: "restoring" }
    | { status: "signed-out"; ended: boolean }
    | { status: "signed-in"; account: Account };

export const SESSION_KEYS = {
    renewalToken: "genos.session.renewal",
    account: "genos.session.account",
    wipePending: "genos.session.wipe",
} as const;

/** Renew when the access token has less than this left. */
const RENEW_MARGIN_MS = 30_000;

/** Removes something a session left on the device: a database, drafts, web data. */
export type Wiper = () => Promise<void>;

export class Session {
    private state_: SessionState = { status: "restoring" };
    private access: { token: string; expiresAt: number } | null = null;
    /** A renewal token the key store refused to save. It is newer than the stored one. */
    private unsaved: string | null = null;
    private renewing: Promise<string | null> | null = null;
    /** Goes up at every sign-in and sign-out, so a late answer for an older session is dropped. */
    private generation = 0;
    /** Writes to the device happen one after another, in the order they were asked for. */
    private queue: Promise<unknown> = Promise.resolve();
    private listeners = new Set<() => void>();
    private wipers = new Set<Wiper>();

    constructor(
        private readonly store: SecretStore,
        private readonly server: SessionServer,
        private readonly now: () => number = Date.now
    ) {}

    get state(): SessionState {
        return this.state_;
    }

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => void this.listeners.delete(listener);
    };

    /** Register before `restore`, so an interrupted clearing can finish. */
    addWiper(wiper: Wiper): () => void {
        this.wipers.add(wiper);
        return () => void this.wipers.delete(wiper);
    }

    /** At app start. Needs no network, so the app opens with its content when offline. */
    async restore(): Promise<void> {
        const generation = this.generation;
        const account = await this.serial(async () => {
            if (await this.store.get(SESSION_KEYS.wipePending)) {
                // Whatever is left was meant to be gone, also if it still cannot be removed.
                await this.wipe();
                return null;
            }
            const [token, stored] = await Promise.all([
                this.store.get(SESSION_KEYS.renewalToken),
                this.store.get(SESSION_KEYS.account),
            ]);
            const parsed = token ? parseAccount(stored) : null;
            if (!parsed && (token || stored)) await this.wipe();
            return parsed;
        });
        if (generation !== this.generation) return;
        this.setState(
            account ? { status: "signed-in", account } : { status: "signed-out", ended: false }
        );
    }

    /** After a sign-in of any kind. */
    async start(grant: Grant): Promise<void> {
        const generation = ++this.generation;
        this.access = null;
        this.unsaved = null;
        this.renewing = null;
        const { account, ...tokens } = grant;
        await this.serial(async () => {
            // Nothing of an earlier account may be left under a new one.
            if (!(await this.wipe())) throw new Error("the device could not be cleared");
            await this.store.set(SESSION_KEYS.account, JSON.stringify(account));
            await this.store.set(SESSION_KEYS.renewalToken, tokens.renewalToken);
        });
        if (generation !== this.generation) return;
        this.keep(tokens);
        this.setState({ status: "signed-in", account });
    }

    /**
     * A token to send now, or null when there is none to be had. After a request was refused,
     * pass the refused token: it is renewed once, however many requests were refused together.
     */
    async accessToken(options: { refused?: string } = {}): Promise<string | null> {
        const access = this.access;
        if (
            access &&
            access.token !== options.refused &&
            access.expiresAt - this.now() > RENEW_MARGIN_MS
        ) {
            return access.token;
        }
        if (this.state_.status !== "signed-in") return null;
        if (!this.renewing) {
            // Cleared only by itself: a sign-in or sign-out may have replaced it meanwhile.
            const run: Promise<string | null> = this.renew()
                // The key store can refuse to answer, for one before the first unlock.
                .catch(() => null)
                .finally(() => {
                    if (this.renewing === run) this.renewing = null;
                });
            this.renewing = run;
        }
        return this.renewing;
    }

    /** Sign-out that the person asked for. */
    async signOut(): Promise<void> {
        const token = await this.close(false);
        // Best effort: the device is already clean, with or without a network.
        if (token) await this.server.end(token).catch(() => {});
    }

    /** Removes whatever is on the device without telling the server, for a fresh install. */
    async discard(): Promise<void> {
        await this.close(false);
    }

    private async close(ended: boolean): Promise<string | null> {
        this.generation += 1;
        this.access = null;
        this.renewing = null;
        const unsaved = this.unsaved;
        this.unsaved = null;
        this.setState({ status: "signed-out", ended });
        return this.serial(async () => {
            const token =
                unsaved ?? (await this.store.get(SESSION_KEYS.renewalToken).catch(() => null));
            await this.wipe();
            return token;
        });
    }

    private async renew(): Promise<string | null> {
        const generation = this.generation;
        const current = () => generation === this.generation;
        const token =
            this.unsaved ?? (await this.serial(() => this.store.get(SESSION_KEYS.renewalToken)));
        if (!current()) return null;
        if (!token) {
            await this.close(true);
            return null;
        }
        const answer = await this.server
            .renew(token)
            .catch((): RenewAnswer => ({ kind: "unavailable" }));

        if (answer.kind === "unavailable") return null;
        if (answer.kind === "ended") {
            if (current()) await this.close(true);
            return null;
        }
        // The new renewal token is saved before the new access token is used.
        const saved = await this.serial(async () => {
            if (!current()) return false;
            const { renewalToken } = answer.tokens;
            try {
                await this.store.set(SESSION_KEYS.renewalToken, renewalToken);
                this.unsaved = null;
            } catch {
                // The old one is used up: keep the new one in memory until it can be saved.
                this.unsaved = renewalToken;
            }
            return true;
        });
        if (!saved || !current()) {
            // Signed out while the answer was on its way.
            await this.server.end(answer.tokens.renewalToken).catch(() => {});
            return null;
        }
        this.keep(answer.tokens);
        return answer.tokens.accessToken;
    }

    private keep({ accessToken, expiresIn }: Tokens) {
        this.access = { token: accessToken, expiresAt: this.now() + expiresIn * 1000 };
    }

    /**
     * Removes everything a session left, as far as it can, and says whether all of it went.
     * Call only inside `serial`.
     */
    private async wipe(): Promise<boolean> {
        // The mark makes the next start finish the job. Failing to set it must not stop it.
        const marked = await settled(() => this.store.set(SESSION_KEYS.wipePending, "1"));
        const results = await Promise.all([
            settled(() => this.store.delete(SESSION_KEYS.renewalToken)),
            settled(() => this.store.delete(SESSION_KEYS.account)),
            ...[...this.wipers].map(settled),
        ]);
        const done = results.every(Boolean);
        if (done && marked) await settled(() => this.store.delete(SESSION_KEYS.wipePending));
        return done;
    }

    private serial<T>(work: () => Promise<T>): Promise<T> {
        const next = this.queue.then(work, work);
        this.queue = next.catch(() => {});
        return next;
    }

    private setState(state: SessionState) {
        this.state_ = state;
        this.listeners.forEach((listener) => listener());
    }
}

const settled = (work: () => Promise<unknown>): Promise<boolean> =>
    Promise.resolve()
        .then(work)
        .then(
            () => true,
            () => false
        );

function parseAccount(stored: string | null): Account | null {
    try {
        const value = JSON.parse(stored ?? "null") as Partial<Account> | null;
        return value &&
            typeof value.userId === "string" &&
            typeof value.teamId === "string" &&
            typeof value.name === "string"
            ? { userId: value.userId, teamId: value.teamId, name: value.name }
            : null;
    } catch {
        return null;
    }
}
