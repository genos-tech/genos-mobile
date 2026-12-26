/**
 * The live connection. It reconnects by itself, always with a current token, and says each time it
 * is connected so that what was missed can be fetched. While it is connected it reports that its
 * person is here: the app keeps it open only while it is in front.
 */
// Every JavaScript runtime has these. Declared here because this folder has no platform types.
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const setInterval: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;
declare const clearInterval: (id: number | undefined) => void;

export interface LiveSocket {
    onConnect(handler: () => void): void;
    /** The connection is gone or was refused. */
    onClose(handler: () => void): void;
    onEvent(handler: (name: string, payload: unknown) => void): void;
    /** Rejects when no answer arrives in time. */
    request(name: string, payload: unknown): Promise<unknown>;
    /** No answer is asked for or waited for. */
    send(name: string, payload: unknown): void;
    close(): void;
}

export interface LiveOptions {
    connect(token: string): LiveSocket;
    token(): Promise<string | null>;
    onConnected(): void;
    /** The connection that was up is gone, for whatever reason. */
    onDropped?(): void;
    /** There is no connection, and there was none for a while. */
    onOffline?(): void;
    onEvent(name: string, payload: unknown): void;
    random?: () => number;
}

const FIRST_RETRY_MS = 1_000;
const LONGEST_RETRY_MS = 30_000;
/** How often the open connection is given a renewed token. */
const TOKEN_CHECK_MS = 20_000;
/** Under a minute: the web counts a person it has not heard from for 60 s as gone. */
const PRESENCE_PING_MS = 55_000;
/** A short gap, such as at the start or when the network changes, is not worth telling. */
const OFFLINE_AFTER_MS = 4_000;

export class LiveConnection {
    private socket: LiveSocket | null = null;
    private online = false;
    /** Tells the others that this person is here, and what the server has of them now. */
    report = () => {};
    private running = false;
    private failures = 0;
    private attempt = 0;
    private bound = "";
    private retry: number | undefined;
    private check: number | undefined;
    private ping: number | undefined;
    private gap: number | undefined;

    constructor(private readonly options: LiveOptions) {}

    get connected(): boolean {
        return this.online;
    }

    /** Also after the app comes back to the front: a socket that slept is not trusted. */
    start(): void {
        this.stop();
        this.running = true;
        this.failures = 0;
        this.watchGap();
        void this.open();
    }

    stop(): void {
        this.running = false;
        this.attempt += 1;
        this.drop();
        clearTimeout(this.gap);
        this.gap = undefined;
    }

    private watchGap() {
        const { onOffline } = this.options;
        if (onOffline) this.gap ??= setTimeout(onOffline, OFFLINE_AFTER_MS);
    }

    /** The answer, or null when it is not known whether the server got the request. */
    async request(name: string, payload: unknown): Promise<unknown> {
        if (!this.socket || !this.online) return null;
        return this.socket.request(name, payload).catch(() => null);
    }

    private async open() {
        const attempt = ++this.attempt;
        const token = await this.options.token().catch(() => null);
        if (!this.running || attempt !== this.attempt) return;
        if (!token) return this.later();

        const socket = this.options.connect(token);
        this.socket = socket;
        this.bound = token;
        const current = () => this.socket === socket;
        socket.onConnect(() => {
            if (!current()) return;
            this.online = true;
            this.failures = 0;
            clearTimeout(this.gap);
            this.gap = undefined;
            this.check = setInterval(() => void this.rebind(), TOKEN_CHECK_MS);
            const report = () => socket.send("presence.ping", {});
            this.report = report;
            report();
            this.ping = setInterval(report, PRESENCE_PING_MS);
            this.options.onConnected();
        });
        socket.onClose(() => {
            if (!current()) return;
            this.drop();
            this.later();
        });
        socket.onEvent((name, payload) => {
            if (current()) this.options.onEvent(name, payload);
        });
    }

    private async rebind() {
        const token = await this.options.token().catch(() => null);
        if (!token || token === this.bound || !this.socket || !this.online) return;
        const answer = (await this.socket
            .request("rebind_token", { token })
            .catch(() => null)) as { ok?: boolean } | null;
        // Not taken: tried again at the next check.
        if (answer?.ok) this.bound = token;
    }

    private drop() {
        clearTimeout(this.retry);
        clearInterval(this.check);
        clearInterval(this.ping);
        const { socket, online } = this;
        this.socket = null;
        this.online = false;
        this.report = () => {};
        socket?.close();
        if (!online) return;
        this.options.onDropped?.();
        if (this.running) this.watchGap();
    }

    private later() {
        if (!this.running) return;
        const base = Math.min(FIRST_RETRY_MS * 2 ** this.failures, LONGEST_RETRY_MS);
        this.failures += 1;
        // Spread out, so that many phones do not come back in the same second.
        const wait = base * (0.5 + (this.options.random ?? Math.random)() / 2);
        clearTimeout(this.retry);
        this.retry = setTimeout(() => void this.open(), wait);
    }
}
