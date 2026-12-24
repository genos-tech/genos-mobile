/**
 * Whether the server still takes this version of the app. It names the lowest one per app; only a
 * clear answer changes anything, so an outage never locks a person out.
 */
export const VERSIONS_PATH = "/api/v2/app/versions/";

/** This app's names in the server's list. */
export type AppName = "iphone" | "android";

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

/** Compared number by number. A version that cannot be read is below nothing. */
export function isBelow(version: string, minimum: string): boolean {
    if (!VERSION.test(version) || !VERSION.test(minimum)) return false;
    const have = version.split(".").map(Number);
    const need = minimum.split(".").map(Number);
    const at = need.findIndex((part, index) => part !== have[index]);
    return at >= 0 && have[at]! < need[at]!;
}

/** What the server's list says about this app, or null when it is not such a list. */
export function isOutdated(list: unknown, app: AppName, version: string): boolean | null {
    if (!isObject(list)) return null;
    const entry = list[app];
    const minimum = isObject(entry) ? entry.minimum : undefined;
    // No entry, an empty one or one of another shape: no limit.
    return typeof minimum === "string" && isBelow(version, minimum);
}

export interface UpdateCheck {
    /** Too old, as the server last said. */
    readonly outdated: boolean;
    subscribe: (listener: () => void) => () => void;
    /** Asks again. False when the server's list could not be had: nothing changes then. */
    check: () => Promise<boolean>;
}

export function createUpdateCheck(options: {
    app: AppName;
    version: string;
    /** The server's list. Rejects when it cannot be had. */
    ask: () => Promise<unknown>;
}): UpdateCheck {
    let outdated = false;
    let running: Promise<boolean> | null = null;
    const listeners = new Set<() => void>();

    async function run(): Promise<boolean> {
        const list = await options.ask().catch(() => null);
        const next = isOutdated(list, options.app, options.version);
        if (next === null) return false;
        if (next !== outdated) {
            outdated = next;
            listeners.forEach((listener) => listener());
        }
        return true;
    }

    return {
        get outdated() {
            return outdated;
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        check() {
            running ??= run().finally(() => {
                running = null;
            });
            return running;
        },
    };
}
