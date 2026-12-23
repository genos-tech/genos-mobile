/**
 * The signed-in session of an app that keeps its own renewal token (the phone app; the web app
 * uses a cookie, but follows the same rules).
 *
 * The rules:
 * - The renewal token is only ever in the device's key store. The access token is only in memory.
 * - Only one renewal runs at a time. The server replaces the renewal token on every use, and a
 *   used one that comes back ends the session.
 * - The new renewal token is saved before the new access token is used. If it cannot be saved,
 *   neither is used: the stored one still works until the server sees that the next one arrived.
 * - "Offline" or "the server has trouble" never signs anyone out. Only the server saying the
 *   session is over does.
 * - Sign-out clears everything on the device, also when the server cannot be reached, and a
 *   clearing that was interrupted is finished at the next start. Until the server confirms the
 *   end, the renewal token alone stays in the key store, to ask again and for nothing else.
 */
export interface SecretStore {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
}

export interface Account {
    userId: string;
    /** Null until it is known which team this device is used for. */
    teamId: string | null;
    name: string;
    email: string;
}

/** An account the app can open: its team is known. */
export type TeamAccount = Account & { teamId: string };

export const isTeamAccount = (account: Account): account is TeamAccount => account.teamId !== null;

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
    /** "ended" only when the server confirmed it. Anything else is tried again. */
    end(renewalToken: string): Promise<"ended" | "unavailable">;
}

export type SessionState =
    | { status: "restoring" }
    | { status: "signed-out"; ended: boolean }
    | { status: "signed-in"; account: Account };

export const SESSION_KEYS = {
    renewalToken: "genos.session.renewal",
    account: "genos.session.account",
    wipePending: "genos.session.wipe",
    ending: "genos.session.ending",
} as const;

/** A session the person signed out of, which the server has not confirmed yet. */
interface Ending {
    token: string;
    since: number;
}

/** The server ends an unused session by itself after this long, so asking has no more use. */
const LONGEST_ENDING_MS = 30 * 24 * 60 * 60 * 1000;
/** A key store value has to stay small. */
const MOST_ENDINGS = 5;

/** Renew when the access token has less than this left. */
const RENEW_MARGIN_MS = 30_000;

/** Removes something a session left on the device: a database, drafts, web data. */
export type Wiper = () => Promise<void>;

export class Session {
    private state_: SessionState = { status: "restoring" };
    private access: { token: string; expiresAt: number } | null = null;
    private renewing: Promise<string | null> | null = null;
    /** Goes up at every sign-in and sign-out, so a late answer for an older session is dropped. */
    private generation = 0;
    /** Writes to the device happen one after another, in the order they were asked for. */
    private queue: Promise<unknown> = Promise.resolve();
    private listeners = new Set<() => void>();
    private wipers = new Set<Wiper>();
    private unconfirmed = false;
    private finishing: Promise<void> = Promise.resolve();

    constructor(
        private readonly store: SecretStore,
        private readonly server: SessionServer,
        private readonly now: () => number = Date.now
    ) {}

    get state(): SessionState {
        return this.state_;
    }

    /** Signed out here, while the server has not confirmed that the session is over. */
    get signOutUnconfirmed(): boolean {
        return this.unconfirmed;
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
        this.renewing = null;
        const { account, ...tokens } = grant;
        try {
            await this.serial(async () => {
                // Nothing of an earlier account may be left under a new one.
                if (!(await this.wipe())) throw new Error("the device could not be cleared");
                try {
                    await this.store.set(SESSION_KEYS.account, JSON.stringify(account));
                    await this.store.set(SESSION_KEYS.renewalToken, tokens.renewalToken);
                } catch (error) {
                    await this.wipe();
                    throw error;
                }
            });
        } catch (error) {
            // A session this device cannot keep is not left open on the server.
            await this.server.end(tokens.renewalToken).catch(() => {});
            throw error;
        }
        if (generation !== this.generation) return;
        this.keep(tokens);
        this.setState({ status: "signed-in", account });
    }

    /** The person chose the team this device is used for. */
    async chooseTeam(teamId: string): Promise<void> {
        const { generation, state_: state } = this;
        if (state.status !== "signed-in") return;
        const account = { ...state.account, teamId };
        await this.serial(async () => {
            if (generation !== this.generation) return;
            await this.store.set(SESSION_KEYS.account, JSON.stringify(account));
        });
        if (generation === this.generation) this.setState({ status: "signed-in", account });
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

    /** Sign-out that the person asked for. The device is clean before the server is asked. */
    async signOut(): Promise<void> {
        const unsaved = await this.close(false, true);
        // The key store would not keep it, so this is the only try there can be.
        if (unsaved) await this.server.end(unsaved).catch(() => {});
        await this.finishSignOut();
    }

    /** Removes whatever is on the device without telling the server, for a fresh install. */
    async discard(): Promise<void> {
        await this.close(false, false);
        await this.serial(() => this.saveEndings([]));
    }

    /**
     * Asks the server again to end what the person signed out of, and clears what could not be
     * cleared then. Call it at start, when the app comes to the front, and now and then.
     */
    finishSignOut(): Promise<void> {
        // One after another: a sign-out during an earlier pass gets a pass of its own.
        this.finishing = this.finishing
            .then(() => this.finish())
            // The key store can refuse to answer. The next call tries again.
            .catch(() => {});
        return this.finishing;
    }

    private async finish(): Promise<void> {
        const endings = await this.serial(async () => {
            const signedOut = this.state_.status === "signed-out";
            if (signedOut && (await this.store.get(SESSION_KEYS.wipePending))) await this.wipe();
            const stored = await this.endings();
            const current = stored.filter((e) => this.now() - e.since < LONGEST_ENDING_MS);
            if (current.length < stored.length) await this.saveEndings(current);
            return current;
        });
        if (!endings.length) this.setUnconfirmed(false);
        for (const { token } of endings) {
            const answer = await this.server.end(token).catch(() => "unavailable" as const);
            if (answer !== "ended") return this.setUnconfirmed(true);
            await this.serial(async () => {
                const rest = (await this.endings()).filter((e) => e.token !== token);
                await this.saveEndings(rest);
                this.setUnconfirmed(rest.length > 0);
            });
        }
    }

    private async endings(): Promise<Ending[]> {
        return parseEndings(await this.store.get(SESSION_KEYS.ending));
    }

    private saveEndings(endings: Ending[]): Promise<void> {
        return endings.length
            ? this.store.set(SESSION_KEYS.ending, JSON.stringify(endings.slice(-MOST_ENDINGS)))
            : this.store.delete(SESSION_KEYS.ending);
    }

    /** Answers the token the server must still be told about, when it could not be noted. */
    private async close(ended: boolean, tellServer: boolean): Promise<string | null> {
        this.generation += 1;
        this.access = null;
        this.renewing = null;
        this.setState({ status: "signed-out", ended });
        return this.serial(async () => {
            let token: string | null = null;
            if (tellServer) {
                // No failure here may stop the clearing.
                await settled(async () => {
                    token = await this.store.get(SESSION_KEYS.renewalToken);
                    if (!token) return;
                    const endings = await this.endings();
                    await this.saveEndings([...endings, { token, since: this.now() }]);
                    token = null;
                });
            }
            await this.wipe();
            return token;
        });
    }

    private async renew(): Promise<string | null> {
        const generation = this.generation;
        const current = () => generation === this.generation;
        const token = await this.serial(() => this.store.get(SESSION_KEYS.renewalToken));
        if (!current()) return null;
        if (!token) {
            // The key store answered and has none, so there is no session left to keep.
            await this.close(true, false);
            return null;
        }
        const answer = await this.server
            .renew(token)
            .catch((): RenewAnswer => ({ kind: "unavailable" }));

        if (answer.kind === "unavailable") return null;
        if (answer.kind === "ended") {
            if (current()) await this.close(true, false);
            return null;
        }
        // The new renewal token is saved before the new access token is used.
        // When that fails, this throws and both are dropped. The stored one goes on working.
        await this.serial(async () => {
            if (!current()) return;
            await this.store.set(SESSION_KEYS.renewalToken, answer.tokens.renewalToken);
        });
        if (!current()) {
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

    private setUnconfirmed(value: boolean) {
        if (value === this.unconfirmed) return;
        this.unconfirmed = value;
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
    const value = parse(stored) as Partial<Account> | null;
    return value &&
        typeof value.userId === "string" &&
        (typeof value.teamId === "string" || value.teamId === null) &&
        typeof value.name === "string" &&
        typeof value.email === "string"
        ? { userId: value.userId, teamId: value.teamId, name: value.name, email: value.email }
        : null;
}

function parseEndings(stored: string | null): Ending[] {
    const value = parse(stored);
    return Array.isArray(value)
        ? value.filter(
              (e: Partial<Ending> | null): e is Ending =>
                  typeof e?.token === "string" && typeof e.since === "number"
          )
        : [];
}

function parse(stored: string | null): unknown {
    try {
        return JSON.parse(stored ?? "null");
    } catch {
        return null;
    }
}
