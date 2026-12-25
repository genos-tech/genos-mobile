/**
 * Logs without personal data. An event is a fixed name. A caller passes counts, status codes and
 * yes/no. As text, only an error's class name or an UPPER_CASE code passes, and nothing with a
 * digit; every other text is replaced, so a name, message, address or token is not written.
 *
 * Nothing leaves the device: there is no crash service and no analytics.
 */
type Fields = Record<string, unknown>;

const TEXT = /^(?:[A-Za-z]{0,40}Error|[A-Z][A-Z_]{1,39})$/;

export function clean(fields: Fields): Record<string, number | boolean | string> {
    return Object.fromEntries(
        Object.entries(fields).map(([key, value]) => [
            key,
            typeof value === "number" || typeof value === "boolean"
                ? value
                : typeof value === "string" && TEXT.test(value)
                  ? value
                  : "[removed]",
        ])
    );
}

function write(level: "info" | "warn" | "error", event: string, fields: Fields = {}) {
    if (level === "info" && !__DEV__) return;
    console[level](`[genos] ${event}`, clean(fields));
}

export const log = {
    info: (event: string, fields?: Fields) => write("info", event, fields),
    warn: (event: string, fields?: Fields) => write("warn", event, fields),
    error: (event: string, fields?: Fields) => write("error", event, fields),
    /** How long something took. Written in a release build too: it is read off a real phone. */
    timing: (event: string, fields?: Fields) =>
        console.log(`[genos] ${event}`, clean(fields ?? {})),
};
