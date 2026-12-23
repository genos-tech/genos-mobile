/**
 * Logs without personal data. An event is a fixed name; a field is a number, a yes/no or a short
 * code. Anything else (a name, a message, an address, a token) is replaced before it is written.
 *
 * Nothing leaves the device: there is no crash service and no analytics.
 */
type Fields = Record<string, unknown>;

const CODE = /^[A-Za-z0-9_.:-]{1,40}$/;

export function clean(fields: Fields): Record<string, number | boolean | string> {
    return Object.fromEntries(
        Object.entries(fields).map(([key, value]) => [
            key,
            typeof value === "number" || typeof value === "boolean"
                ? value
                : typeof value === "string" && CODE.test(value)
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
};
