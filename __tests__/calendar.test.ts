import { ApiError, createApi } from "@shared/api";
import {
    addDays,
    byDays,
    type CalendarCopy,
    type CalendarEvent,
    chosenSources,
    createCalendar,
    dayOf,
    loadCalendar,
    plainText,
    readSources,
    timeOf,
} from "@shared/calendar";

const NOW = new Date("2026-03-04T10:00:00").getTime();
const TODAY = "2026-03-04";
const at = (day: string, time: string) => new Date(`${day}T${time}:00`).toISOString();

const listed = {
    calendars: [
        { id: "me@x.com", account_id: "a1", summary: "Work", primary: true, selected: true },
        { id: "team@x.com", account_id: "a1", summary: "Team", background_color: "#00ff00" },
        { id: "other@x.com", account_id: "a1", summary: "Ben", access_role: "freeBusyReader" },
    ],
    failed_accounts: [],
};
const WORK = { account_id: "a1", calendar_id: "me@x.com" };

function server(
    items: unknown[],
    {
        ticks,
        failed = [],
        accounts = [],
        noSettings = false,
    }: { ticks?: string[]; failed?: unknown[]; accounts?: unknown[]; noSettings?: boolean } = {}
) {
    const asked: Record<string, string | undefined>[] = [];
    const api = {
        async get(path: string, query?: Record<string, string | undefined>) {
            if (path === "/api/v2/calendar/list/") return { ...listed, failed_accounts: accounts };
            if (path === "/api/v2/user/preferences/ui-settings/") {
                if (noSettings) throw new ApiError("server", 500);
                return { ui_settings: ticks ? { calendarSources: ticks } : {} };
            }
            asked.push(query!);
            return { items, failed_sources: failed };
        },
    };
    return { api: api as never, asked };
}

describe("which calendars", () => {
    const sources = readSources(listed);
    test("those ticked on the web, which the account keeps", () => {
        const chosen = chosenSources(sources, {
            ui_settings: { calendarSources: ["a1:team@x.com", "a1:gone@x.com"] },
        });
        expect(chosen.map((one) => one.name)).toEqual(["Team"]);
    });
    test("without that, Google's own ticks and the person's calendar", () => {
        expect(chosenSources(sources, null).map((one) => one.name)).toEqual(["Work"]);
    });
    test("Google's color, else one of the web app's that is still free", () => {
        const [work, team] = sources;
        expect(team!.color).toBe("#00ff00");
        expect(work!.color).toMatch(/^#[0-9A-F]{6}$/i);
        expect(new Set(sources.map((one) => one.color)).size).toBe(3);
    });
});

describe("reading", () => {
    test("asks for today and thirteen days more, of the chosen calendars", async () => {
        const { api, asked } = server([]);
        await loadCalendar(api, NOW);
        expect(asked[0]).toEqual({
            sources: "a1:me@x.com",
            from: new Date("2026-03-04T00:00:00").toISOString(),
            to: new Date("2026-03-18T00:00:00").toISOString(),
            max_results: "250",
        });
    });

    test("an event: its call, its people without rooms, its words without tags", async () => {
        const { api } = server([
            {
                id: "e1",
                summary: " Review ",
                start: { dateTime: at(TODAY, "11:00") },
                end: { dateTime: at(TODAY, "12:00") },
                location: "Room 3",
                description: "<p>Bring&nbsp;both</p><ul><li>drafts &amp; notes</li></ul>",
                conferenceData: {
                    entryPoints: [
                        { entryPointType: "phone", uri: "tel:123" },
                        { entryPointType: "video", uri: "https://zoom.us/j/1" },
                    ],
                },
                htmlLink: "https://calendar.google.com/event?eid=1",
                attendees: [
                    { email: "me@x.com", self: true, responseStatus: "declined" },
                    { email: "room@x.com", resource: true },
                    {
                        email: "a@x.com",
                        displayName: "Aiko",
                        organizer: true,
                        responseStatus: "accepted",
                    },
                ],
                _source: WORK,
            },
        ]);
        const [event] = (await loadCalendar(api, NOW)).events;
        expect(event).toMatchObject({
            key: "a1:me@x.com:e1",
            title: "Review",
            allDay: false,
            place: "Room 3",
            join: "https://zoom.us/j/1",
            notes: "Bring both\n• drafts & notes",
            calendar: "Work",
        });
        expect(event!.people.map((one) => [one.name, one.answer, one.me])).toEqual([
            ["Aiko", "yes", false],
            ["me@x.com", "no", true],
        ]);
    });

    test("an address that is not https is not opened", async () => {
        const { api } = server([
            {
                id: "e1",
                start: { date: TODAY },
                end: { date: addDays(TODAY, 1) },
                hangoutLink: "javascript:alert(1)",
                htmlLink: "http://example.com",
                _source: WORK,
            },
        ]);
        const [event] = (await loadCalendar(api, NOW)).events;
        expect(event).toMatchObject({ join: null, link: null, firstDay: TODAY, lastDay: TODAY });
    });

    test("cancelled events and those of no asked calendar are left out", async () => {
        const start = { dateTime: at(TODAY, "11:00") };
        const { api } = server([
            { id: "gone", status: "cancelled", start, _source: WORK },
            { id: "other", start, _source: { account_id: "a1", calendar_id: "x" } },
            { id: "no-time", _source: WORK },
        ]);
        expect((await loadCalendar(api, NOW)).events).toEqual([]);
    });

    test("one calendar of two unread is said; none read keeps what there was", async () => {
        const ticks = ["a1:me@x.com", "a1:team@x.com"];
        const some = server([], { ticks, failed: [{ reason: "calendar_api_error" }] });
        await expect(loadCalendar(some.api, NOW)).resolves.toMatchObject({ partial: true });
        const none = server([], { failed: [{ reason: "calendar_api_error" }] });
        await expect(loadCalendar(none.api, NOW)).rejects.toBeInstanceOf(ApiError);
    });
});

describe("what is missing is said, and only that", () => {
    const reason = (value: string) => [{ account_id: "a2", reason: value }];

    test("an account used only to sign in has nothing missing", async () => {
        const { api } = server([], { accounts: reason("calendar_scope_missing") });
        await expect(loadCalendar(api, NOW)).resolves.toMatchObject({
            partial: false,
            reconnect: false,
        });
    });

    test("an ended connection of one account asks for it again", async () => {
        const { api } = server([], { accounts: reason("google_reauth_required") });
        await expect(loadCalendar(api, NOW)).resolves.toMatchObject({
            partial: true,
            reconnect: true,
        });
    });

    test("a calendar with as many events as one answer holds", async () => {
        const items = Array.from({ length: 250 }, (_, at_) => ({
            id: `e${at_}`,
            start: { dateTime: at(TODAY, "11:00") },
            _source: WORK,
        }));
        const { api } = server(items);
        await expect(loadCalendar(api, NOW)).resolves.toMatchObject({ partial: true });
    });

    test("without the person's ticks nothing is read, so the copy stays", async () => {
        const { api } = server([], { noSettings: true });
        await expect(loadCalendar(api, NOW)).rejects.toBeInstanceOf(ApiError);
    });

    test("a cut does not lose the person among many, nor the count", async () => {
        const many = Array.from({ length: 150 }, (_, n) => ({ email: `p${n}@x.com` }));
        const { api } = server([
            {
                id: "e1",
                start: { dateTime: at(TODAY, "11:00") },
                attendees: [...many, { email: "me@x.com", self: true }],
                _source: WORK,
            },
        ]);
        const [event] = (await loadCalendar(api, NOW)).events;
        expect(event!.people).toHaveLength(100);
        expect(event!.people[0]).toMatchObject({ me: true });
        expect(event!.invited).toBe(151);
    });
});

test("a link written as words keeps its address; a long text is not cut inside one", async () => {
    expect(plainText('<a href="https://x.com/j?a=1&amp;b=2">Join the meeting</a>')).toBe(
        "Join the meeting https://x.com/j?a=1&b=2"
    );
    expect(plainText('<a href="https://x.com">https://x.com</a>')).toBe("https://x.com");
    const { api } = server([
        {
            id: "e1",
            start: { dateTime: at(TODAY, "11:00") },
            description: `${"a".repeat(3990)} https://example.com/a/long/address`,
            _source: WORK,
        },
    ]);
    const [event] = (await loadCalendar(api, NOW)).events;
    expect(event!.notes).toBe(`${"a".repeat(3990)} …`);
});

test("tags of a description go only when it is written with them", () => {
    expect(plainText("if a<b and b>c")).toBe("if a<b and b>c");
    expect(plainText("one<br>two")).toBe("one\ntwo");
    // Taking the inner tag out puts the outer one together; that one goes too.
    expect(plainText("<<b>i>in</i>")).toBe("in");
});

const event = (id: string, more: Partial<CalendarEvent>): CalendarEvent => ({
    key: id,
    title: id,
    busy: false,
    allDay: false,
    start: 0,
    end: 0,
    firstDay: "",
    lastDay: "",
    place: "",
    notes: "",
    join: null,
    link: null,
    people: [],
    invited: more.people?.length ?? 0,
    calendar: "Work",
    color: "#000000",
    ...more,
});
const timed = (id: string, from: string, to: string) =>
    event(id, { start: Date.parse(from), end: Date.parse(to) });

describe("by day", () => {
    test("today is always there; another day only with something", () => {
        expect(byDays([], TODAY)).toEqual([{ day: TODAY, events: [] }]);
        const days = byDays([timed("a", "2026-03-06T09:00:00", "2026-03-06T10:00:00")], TODAY);
        expect(days.map((one) => one.day)).toEqual([TODAY, "2026-03-06"]);
    });

    test("whole days first, on each of their days, within the two weeks", () => {
        const trip = event("trip", {
            allDay: true,
            firstDay: "2026-03-01",
            lastDay: "2026-03-05",
        });
        const days = byDays(
            [timed("call", `${TODAY}T09:00:00`, `${TODAY}T10:00:00`), trip],
            TODAY
        );
        expect(days.map((one) => [one.day, one.events.map((e) => e.key)])).toEqual([
            [TODAY, ["trip", "call"]],
            ["2026-03-05", ["trip"]],
        ]);
        const long = event("long", { allDay: true, firstDay: TODAY, lastDay: "2026-06-01" });
        expect(byDays([long], TODAY)).toHaveLength(14);
    });

    test("one from yesterday that still runs counts as today's, one that ended there does not", () => {
        const running = timed("night", "2026-03-03T23:00:00", "2026-03-04T02:00:00");
        const ended = timed("late", "2026-03-03T22:00:00", "2026-03-04T00:00:00");
        expect(byDays([running, ended], TODAY)[0]!.events.map((e) => e.key)).toEqual(["night"]);
    });

    test("where one stands now", () => {
        const one = (from: string, to: string) => timeOf(timed("a", from, to), NOW);
        expect(one(`${TODAY}T08:00:00`, `${TODAY}T09:00:00`)).toBe("past");
        expect(one(`${TODAY}T09:30:00`, `${TODAY}T10:30:00`)).toBe("now");
        expect(one(`${TODAY}T10:15:00`, `${TODAY}T11:00:00`)).toBe("soon");
        expect(one(`${TODAY}T10:16:00`, `${TODAY}T11:00:00`)).toBe("later");
    });
});

describe("what the device keeps", () => {
    const copy: CalendarCopy = {
        at: NOW,
        events: [event("a", {})],
        partial: false,
        reconnect: false,
    };
    function marks(initial?: CalendarCopy) {
        const kept = new Map<string, string>();
        if (initial) kept.set("calendar", JSON.stringify(initial));
        return {
            kept,
            store: {
                mark: async (key: string) => kept.get(key) ?? null,
                setMark: async (key: string, value: string) => void kept.set(key, value),
            },
        };
    }
    const refused = (code?: string, kind: "rejected" | "offline" = "rejected") =>
        new ApiError(kind, 400, false, false, false, code);

    test("shows the copy at once and then what is read", async () => {
        const { kept, store } = marks(copy);
        const next = { ...copy, at: NOW + 1, events: [] };
        const calendar = createCalendar({ store, load: async () => next });
        await calendar.open();
        expect(calendar.get().copy).toEqual(copy);
        await calendar.refresh();
        expect(calendar.get()).toEqual({ copy: next, problem: null, loading: false });
        expect(JSON.parse(kept.get("calendar")!)).toEqual(next);
    });

    test.each([
        [refused(undefined, "offline"), "offline"],
        [refused(), "failed"],
        [refused("google_reauth_required"), "reconnect"],
        [refused("calendar_scope_missing"), "reconnect"],
    ])("keeps the copy when it cannot be read: %s", async (error, problem) => {
        const { store } = marks(copy);
        const calendar = createCalendar({ store, load: () => Promise.reject(error) });
        await calendar.refresh();
        expect(calendar.get()).toEqual({ copy, problem, loading: false });
    });

    test("drops it when Google is disconnected", async () => {
        const { kept, store } = marks(copy);
        const calendar = createCalendar({
            store,
            load: () => Promise.reject(refused("google_not_connected")),
        });
        await calendar.refresh();
        expect(calendar.get()).toEqual({ copy: null, problem: "not-connected", loading: false });
        expect(kept.get("calendar")).toBe('{"missing":"not-connected"}');
    });

    test("knows at the next start that there is no calendar, and does not keep asking", async () => {
        const { store } = marks();
        const load = jest.fn(() => Promise.reject(refused("google_not_connected")));
        let now = NOW;
        await createCalendar({ store, load, now: () => now }).refresh();
        const next = createCalendar({ store, load, now: () => now });
        await next.open();
        expect(next.get()).toEqual({ copy: null, problem: "not-connected", loading: false });
        load.mockClear();
        await next.refreshIfOld();
        await next.refreshIfOld();
        expect(load).toHaveBeenCalledTimes(1);
        now += 31_000;
        await next.refreshIfOld();
        expect(load).toHaveBeenCalledTimes(2);
        // Back from connecting Google on the web: asked at once.
        await next.refreshIfOld(true);
        expect(load).toHaveBeenCalledTimes(3);
    });

    test.each(["google_not_connected", "calendar_scope_missing"])(
        "without a calendar (%s), no answer later changes nothing",
        async (code) => {
            const { store } = marks();
            let error = refused(code);
            const calendar = createCalendar({ store, load: () => Promise.reject(error) });
            await calendar.refresh();
            const before = calendar.get().problem;
            error = refused(undefined, "offline");
            await calendar.refresh();
            expect(calendar.get().problem).toBe(before);
            error = refused();
            await calendar.refresh();
            expect(calendar.get().problem).toBe(before);
        }
    );

    test("keeps that a calendar was never given, not that a copy went out of reach", async () => {
        const none = marks();
        const load = () => Promise.reject(refused("calendar_scope_missing"));
        await createCalendar({ store: none.store, load }).refresh();
        expect(none.kept.get("calendar")).toBe('{"missing":"reconnect"}');
        const some = marks(copy);
        await createCalendar({ store: some.store, load }).refresh();
        expect(JSON.parse(some.kept.get("calendar")!)).toEqual(copy);
    });

    test("reads again only when the copy is old or of another day", async () => {
        const { store } = marks(copy);
        const load = jest.fn(async (now: number) => ({ ...copy, at: now }));
        let now = NOW + 60_000;
        const calendar = createCalendar({ store, load, now: () => now });
        await calendar.refreshIfOld();
        expect(load).not.toHaveBeenCalled();
        now = NOW + 6 * 60_000;
        await calendar.refreshIfOld();
        expect(load).toHaveBeenCalledTimes(1);
        now = new Date(`${addDays(dayOf(NOW), 1)}T00:00:30`).getTime();
        await calendar.refreshIfOld();
        expect(load).toHaveBeenCalledTimes(2);
    });

    test("nothing is written once it is stopped", async () => {
        const { kept, store } = marks();
        let answer: (value: CalendarCopy) => void = () => {};
        const calendar = createCalendar({
            store,
            load: () => new Promise<CalendarCopy>((resolve) => (answer = resolve)),
        });
        const asked = calendar.refresh();
        await new Promise((resolve) => setTimeout(resolve, 0));
        calendar.stop();
        answer(copy);
        await asked;
        expect(kept.has("calendar")).toBe(false);
    });
});

test.each([
    [400, "google_not_connected", "google_not_connected"],
    [400, "google_reauth_required", "google_reauth_required"],
    [403, "calendar_scope_missing", "calendar_scope_missing"],
    [400, "summary, start, and end are required.", undefined],
])("a refusal of %s %s keeps its name", async (status, detail, code) => {
    const api = createApi({
        base: "https://api.example.com",
        send: async () => ({ status, json: async () => ({ detail }) }),
        token: async () => "t",
    });
    await expect(api.get("/api/v2/calendar/list/")).rejects.toMatchObject({ code });
});
