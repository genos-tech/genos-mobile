/**
 * The person's Google calendars as genos-api passes them on: the events of today and the days
 * after it, read and kept on the device. Nothing here changes a calendar; connecting Google is
 * done on the web.
 */
import { type Api, ApiError } from "./api";
import { openable } from "./safe-link";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row =>
    value !== null && typeof value === "object" && !Array.isArray(value);
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** As many days as are asked for, today the first. */
export const DAYS = 14;
/** Calendars read at once. The server reads no more either. */
const MOST_SOURCES = 20;
/** Limits of what is kept: the device's database has one. */
const MOST_EVENTS = 500;
const MOST_PEOPLE = 100;
const MOST_TEXT = 4000;
/** As many events of one calendar as one answer of Google holds; more than that is cut there. */
const MOST_PER_CALENDAR = 250;

export type Answer = "yes" | "no" | "maybe" | "waiting";

export interface Attendee {
    name: string;
    email: string;
    answer: Answer;
    me: boolean;
}

export interface CalendarEvent {
    /** Account, calendar and event: an event's own id is unique only within a calendar. */
    key: string;
    /** "" for one without a title. */
    title: string;
    /** Its calendar shows only when the person is busy, not with what. */
    busy: boolean;
    allDay: boolean;
    /** Milliseconds. For a whole day event: 0, and the days below say when. */
    start: number;
    end: number;
    /** Of a whole day event: the first and the last day, "2026-03-04". */
    firstDay: string;
    lastDay: string;
    place: string;
    notes: string;
    /** The video call, when it has one. */
    join: string | null;
    /** Its page in Google Calendar. */
    link: string | null;
    people: Attendee[];
    /** How many are invited: the list above stops at some number. */
    invited: number;
    /** The calendar it is in. */
    calendar: string;
    color: string;
}

export interface CalendarCopy {
    /** When it was read. */
    at: number;
    events: CalendarEvent[];
    /** A calendar could not be read, or there were more events than are kept. */
    partial: boolean;
    /** Google ended the connection of one of the accounts: its events are not here. */
    reconnect: boolean;
}

export type CalendarProblem = "not-connected" | "reconnect" | "offline" | "failed";

interface Source {
    key: string;
    accountId: string;
    id: string;
    name: string;
    primary: boolean;
    selected: boolean;
    color: string;
    busyOnly: boolean;
}

/** The web app's colors for a calendar without one of its own, chosen the same way. */
export const CALENDAR_COLORS = [
    "#4285F4",
    "#B26BD8",
    "#F5A623",
    "#00A3A3",
    "#E8688F",
    "#7CB342",
    "#F06292",
    "#5C6BC0",
];

const hash = (value: string): number => {
    let h = 0x811c9dc5;
    for (let i = 0; i < value.length; i++) {
        h ^= value.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
};

const isHex = (value: unknown): value is string =>
    typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);

export function readSources(answer: unknown): Source[] {
    const listed = rows(isRow(answer) ? answer.calendars : null).filter(
        (row) => text(row.id) && text(row.account_id)
    );
    const taken = new Set(
        listed.flatMap((row) =>
            isHex(row.background_color) ? [row.background_color.toLowerCase()] : []
        )
    );
    return listed.map((row) => {
        const accountId = text(row.account_id);
        const id = text(row.id);
        const key = `${accountId}:${id}`;
        let color: string;
        if (isHex(row.background_color)) color = row.background_color;
        else {
            const from = hash(key) % CALENDAR_COLORS.length;
            const free = CALENDAR_COLORS.map(
                (_, i) => CALENDAR_COLORS[(from + i) % CALENDAR_COLORS.length]!
            ).find((one) => !taken.has(one.toLowerCase()));
            color = free ?? CALENDAR_COLORS[from]!;
            taken.add(color.toLowerCase());
        }
        return {
            key,
            accountId,
            id,
            name: text(row.summary),
            primary: row.primary === true,
            selected: row.selected === true,
            color,
            busyOnly: row.access_role === "freeBusyReader",
        };
    });
}

/**
 * Those the person ticked on the web, which the account keeps; without that, those ticked in
 * Google Calendar and their own.
 */
export function chosenSources(sources: Source[], settings: unknown): Source[] {
    const ui = isRow(settings) && isRow(settings.ui_settings) ? settings.ui_settings : {};
    const ticked = new Set(Array.isArray(ui.calendarSources) ? ui.calendarSources : []);
    const stored = sources.filter((source) => ticked.has(source.key));
    if (stored.length) return stored;
    const defaults = sources.filter((source) => source.selected || source.primary);
    return defaults.length ? defaults : sources;
}

const ENTITIES: Record<string, string> = {
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&nbsp;": " ",
    "&amp;": "&",
};

/** Until nothing changes: taking one tag out can put the two halves of another together. */
function withoutTags(value: string): string {
    let left = value;
    let before: string;
    do {
        before = left;
        left = left.replace(/<[^>]*>/g, "");
    } while (left !== before);
    return left;
}

/** Google Calendar's own editor writes a description as HTML; other apps write plain text. */
export function plainText(value: string): string {
    // A closing tag or a break: "a<b and b>c" is no HTML.
    const marked = /<br\s*\/?>|<\/(a|b|div|i|li|ol|p|span|u|ul|strong|em|h[1-6])>/i.test(value);
    const words = marked
        ? value
              // A link written as words keeps its address next to them.
              .replace(
                  /<a\b[^>]*?href=["'](https:\/\/[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi,
                  (_link, address: string, words: string) =>
                      words.includes("https://") ? words : `${words} ${address}`
              )
              .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, "\n")
              .replace(/<li\b[^>]*>/gi, "• ")
        : value;
    return (marked ? withoutTags(words) : words)
        .replace(/&(lt|gt|quot|#39|nbsp|amp);/g, (entity) => ENTITIES[entity]!)
        .replace(/\r/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/** A long text is cut; an address that the cut would shorten goes whole. */
const cut = (value: string): string =>
    value.length <= MOST_TEXT
        ? value
        : `${value.slice(0, MOST_TEXT).replace(/https?:\/\/\S*$/, "")}…`;

/** Only an https address is opened: anybody can invite the person to an event. */
const secure = (value: unknown): string | null => {
    const opened = openable(text(value));
    return opened && /^https:/i.test(text(value)) ? text(value) : null;
};

const ANSWERS: Record<string, Answer> = { accepted: "yes", declined: "no", tentative: "maybe" };

const two = (n: number) => String(n).padStart(2, "0");

/** A moment's day by the person's own calendar, such as "2026-03-04". */
export function dayOf(at: number): string {
    const day = new Date(at);
    return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

/** The day `count` days after `day`. */
export function addDays(day: string, count: number): string {
    const [year, month, date] = day.split("-").map(Number);
    return dayOf(new Date(year!, month! - 1, date! + count, 12).getTime());
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function readEvent(row: Row, source: Source): CalendarEvent | null {
    const id = text(row.id);
    if (!id || row.status === "cancelled") return null;
    const begins = isRow(row.start) ? row.start : {};
    const ends = isRow(row.end) ? row.end : {};
    const firstDay = DAY.test(text(begins.date)) ? text(begins.date) : "";
    const start = firstDay ? 0 : Date.parse(text(begins.dateTime));
    if (!firstDay && Number.isNaN(start)) return null;
    // Google's end of a whole day event is the day after its last.
    const after = DAY.test(text(ends.date)) ? addDays(text(ends.date), -1) : firstDay;
    const until = Date.parse(text(ends.dateTime));
    const conference = isRow(row.conferenceData) ? row.conferenceData : {};
    const video = rows(conference.entryPoints).find((point) => point.entryPointType === "video");
    const title = text(row.summary);
    const invited = rows(row.attendees)
        // A meeting room is one of the attendees too.
        .filter((one) => one.resource !== true && text(one.email));
    // Who asked and the person themselves come first, so no cut loses them.
    const first = (one: Row) => (one.organizer === true ? 2 : one.self === true ? 1 : 0);
    const people = [...invited]
        .sort((a, b) => first(b) - first(a))
        .slice(0, MOST_PEOPLE)
        .map(
            (one): Attendee => ({
                name: text(one.displayName) || text(one.email),
                email: text(one.email),
                answer: ANSWERS[text(one.responseStatus)] ?? "waiting",
                me: one.self === true,
            })
        );
    return {
        key: `${source.key}:${id}`,
        title,
        busy: !title && source.busyOnly,
        allDay: Boolean(firstDay),
        start,
        end: firstDay ? 0 : Number.isNaN(until) ? start : until,
        firstDay,
        lastDay: after > firstDay ? after : firstDay,
        place: text(row.location),
        notes: cut(plainText(text(row.description))),
        join: secure(row.hangoutLink) ?? secure(video?.uri),
        link: secure(row.htmlLink),
        people,
        invited: invited.length,
        calendar: source.name,
        color: source.color,
    };
}

const reasons = (failed: unknown): string[] => rows(failed).map((row) => text(row.reason));

export async function loadCalendar(api: Api, now: number): Promise<CalendarCopy> {
    const [listed, settings] = await Promise.all([
        api.get<unknown>("/api/v2/calendar/list/"),
        // Without it the calendars the person unticked would show, so it fails as a whole.
        api.get<unknown>("/api/v2/user/preferences/ui-settings/"),
    ]);
    const chosen = chosenSources(readSources(listed), settings);
    // An account that never gave access, such as one used only to sign in, has nothing missing.
    const unread = reasons(isRow(listed) ? listed.failed_accounts : null).filter(
        (reason) => reason !== "calendar_scope_missing"
    );
    const ended = (all: string[]) => all.includes("google_reauth_required");
    if (!chosen.length) {
        return { at: now, events: [], partial: unread.length > 0, reconnect: ended(unread) };
    }
    const asked = chosen.slice(0, MOST_SOURCES);
    const first = new Date(now).setHours(0, 0, 0, 0);
    const past = new Date(first);
    past.setDate(past.getDate() + DAYS);
    const answer = await api.get<unknown>("/api/v2/calendar/events/aggregate/", {
        sources: asked.map((source) => source.key).join(","),
        from: new Date(first).toISOString(),
        to: past.toISOString(),
        max_results: String(MOST_PER_CALENDAR),
    });
    const failed = reasons(isRow(answer) ? answer.failed_sources : null);
    // None of them could be read: what the device has is better than an empty list.
    if (failed.length >= asked.length) throw new ApiError("server", 502);
    const byKey = new Map(asked.map((source) => [source.key, source]));
    const counts = new Map<Source, number>();
    const events = rows(isRow(answer) ? answer.items : null).flatMap((row): CalendarEvent[] => {
        const from = isRow(row._source) ? row._source : {};
        const source = byKey.get(`${text(from.account_id)}:${text(from.calendar_id)}`);
        if (!source) return [];
        counts.set(source, (counts.get(source) ?? 0) + 1);
        const event = readEvent(row, source);
        return event ? [event] : [];
    });
    return {
        at: now,
        events: events.slice(0, MOST_EVENTS),
        partial:
            unread.length > 0 ||
            failed.length > 0 ||
            chosen.length > asked.length ||
            events.length > MOST_EVENTS ||
            [...counts.values()].some((count) => count >= MOST_PER_CALENDAR),
        reconnect: ended(unread) || ended(failed),
    };
}

export interface CalendarDay {
    day: string;
    events: CalendarEvent[];
}

const firstOfDay = (a: CalendarEvent, b: CalendarEvent) =>
    Number(b.allDay) - Number(a.allDay) || a.start - b.start || a.title.localeCompare(b.title);

/**
 * The events by day, from today on. Today is always there, also with nothing in it; another day
 * only when it has something. An event of several whole days stands on each of them, one over
 * midnight on the day it starts.
 */
export function byDays(events: CalendarEvent[], today: string): CalendarDay[] {
    const last = addDays(today, DAYS - 1);
    const days = new Map<string, CalendarEvent[]>([[today, []]]);
    const put = (day: string, event: CalendarEvent) => {
        const list = days.get(day);
        if (list) list.push(event);
        else days.set(day, [event]);
    };
    for (const event of events) {
        if (event.allDay) {
            let day = event.firstDay > today ? event.firstDay : today;
            const until = event.lastDay < last ? event.lastDay : last;
            for (; day <= until; day = addDays(day, 1)) put(day, event);
            continue;
        }
        const begins = dayOf(event.start);
        // One that began before today and still runs counts as today's.
        const day = begins < today ? today : begins;
        if (day > last || (begins < today && dayOf(event.end - 1) < today)) continue;
        put(day, event);
    }
    return [...days.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, list]) => ({ day, events: list.sort(firstOfDay) }));
}

/** A call is offered this long before it starts. */
export const JOIN_EARLY_MS = 15 * 60_000;

/** Where an event stands now. A whole day one is never over or running: it has no time. */
export function timeOf(event: CalendarEvent, now: number): "past" | "now" | "soon" | "later" {
    if (event.allDay) return "later";
    if (event.end <= now) return "past";
    if (event.start <= now) return "now";
    return event.start - now <= JOIN_EARLY_MS ? "soon" : "later";
}

export interface CalendarState {
    /** Null until something was read, ever. */
    copy: CalendarCopy | null;
    /** Why what is shown is not up to date. */
    problem: CalendarProblem | null;
    loading: boolean;
}

export interface CalendarStore {
    mark(key: string): Promise<string | null>;
    setMark(key: string, value: string): Promise<void>;
}

const MARK = "calendar";
/** A copy this old is read again when the calendar is looked at. */
const FRESH_MS = 5 * 60_000;
/** Without a Google calendar it is asked for again no sooner than this. */
const MISSING_MS = 30_000;

/** What is kept in place of a copy, so the next start knows at once that there is none to show. */
type Kept = CalendarCopy | { missing: "not-connected" | "reconnect" };

const problemOf = (error: unknown): CalendarProblem => {
    if (!(error instanceof ApiError)) return "failed";
    if (error.code === "google_not_connected") return "not-connected";
    if (error.code === "google_reauth_required" || error.code === "calendar_scope_missing") {
        return "reconnect";
    }
    return error.kind === "offline" ? "offline" : "failed";
};

export function createCalendar({
    store,
    load,
    now = Date.now,
    onError = () => {},
}: {
    store: CalendarStore;
    /** Null in a build with no servers. */
    load: ((now: number) => Promise<CalendarCopy>) | null;
    now?: () => number;
    onError?: (error: unknown) => void;
}) {
    let state: CalendarState = { copy: null, problem: null, loading: true };
    let opening: Promise<void> | null = null;
    let running: Promise<void> | null = null;
    let stopped = false;
    let askedAt = -Infinity;
    const listeners = new Set<() => void>();
    const set = (next: Partial<CalendarState>) => {
        if (stopped) return;
        state = { ...state, ...next };
        listeners.forEach((listener) => listener());
    };

    const open = () =>
        (opening ??= store
            .mark(MARK)
            .then((text) => {
                if (!text) return;
                const kept = JSON.parse(text) as Kept;
                if ("missing" in kept) set({ problem: kept.missing, loading: false });
                else set({ copy: kept });
            })
            .catch(onError)
            .then(() => {
                // With a copy there is something to show, whether or not it is read again.
                if (!load || state.copy) set({ loading: false });
            }));

    const keep = async (kept: Kept) => {
        if (!stopped) await store.setMark(MARK, JSON.stringify(kept)).catch(onError);
    };

    async function ask() {
        await open();
        if (!load || stopped) return;
        set({ loading: true });
        askedAt = now();
        try {
            const copy = await load(now());
            set({ copy, problem: null, loading: false });
            await keep(copy);
        } catch (error) {
            const found = problemOf(error);
            // That there is no calendar here stays so while nothing else is known.
            const missing =
                !state.copy &&
                (state.problem === "not-connected" || state.problem === "reconnect");
            const problem =
                missing && (found === "offline" || found === "failed") ? state.problem! : found;
            // Disconnected: the person's events do not stay on the device.
            const gone = problem === "not-connected";
            set({ problem, loading: false, ...(gone ? { copy: null } : {}) });
            if (found === "not-connected") await keep({ missing: "not-connected" });
            else {
                // Signed in with Google without ever giving its calendar: nothing to show either.
                if (problem === "reconnect" && !state.copy) await keep({ missing: "reconnect" });
                onError(error);
            }
        }
    }

    /** One request at a time. */
    const refresh = (): Promise<void> =>
        (running ??= ask().finally(() => {
            running = null;
        }));

    return {
        get: () => state,
        open,
        refresh,

        /**
         * Reads again when what there is is old, of another day, or was not had. `back`: the
         * person returns to the app, perhaps from connecting Google, so none is asked for too soon.
         */
        refreshIfOld(back = false): Promise<void> {
            return open().then(() => {
                const { copy, problem } = state;
                const at = now();
                const fresh =
                    (copy &&
                        !problem &&
                        at - copy.at < FRESH_MS &&
                        dayOf(copy.at) === dayOf(at)) ||
                    (!back &&
                        !copy &&
                        (problem === "not-connected" || problem === "reconnect") &&
                        at - askedAt < MISSING_MS);
                return fresh ? undefined : refresh();
            });
        },

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        stop() {
            stopped = true;
            listeners.clear();
        },
    };
}

export type Calendar = ReturnType<typeof createCalendar>;
