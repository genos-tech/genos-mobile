import { en } from "@/i18n/en";
import { createTimes } from "@/i18n/time";
import { previewOf } from "@shared/body";
import { chatRow, FILTERS, messageLine } from "@shared/chat-row";
import type { Chat } from "@shared/chats";
import type { Message } from "@shared/messages";

const words = en.chats.row;
const ben = { userId: "ben", userName: "Ben Okafor" };

const paragraph = (...content: unknown[]) => ({ type: "paragraph", content });
const text = (value: string) => ({ type: "text", text: value, styles: {} });

const chat = (last: Partial<Message> | null, over: Partial<Chat> = {}): Chat => ({
    id: "c",
    kind: 2,
    title: "Front desk",
    unreadCount: 0,
    tsCreated: "2026-01-01T00:00:00Z",
    latestMessage: last && {
        id: "m",
        channelId: "c",
        isThreadReply: false,
        sender: ben,
        tsSent: "2026-01-01T00:00:00Z",
        tsUpdated: "2026-01-01T00:00:00Z",
        deletedAt: null,
        body: [paragraph(text("Hello"))],
        bodyText: "Hello",
        ...last,
    },
    ...over,
});
const row = (...args: Parameters<typeof chat>) => chatRow(chat(...args), "me", words);

test("a line written through an AI app has its mark, a draft and a deleted one have none", () => {
    const through = { metadata: { via: { kind: "oauth", app: "claude" } } };
    expect(row(through).viaApp).toBe("claude");
    expect(row({})).not.toHaveProperty("viaApp");
    expect(chatRow(chat(through), "me", words, "Not sent yet")).not.toHaveProperty("viaApp");
    expect(row({ ...through, deletedAt: "2026-01-02T00:00:00Z" })).not.toHaveProperty("viaApp");
});

test("what an AI app wrote for the person shows as a draft with its mark, after their own", () => {
    const body = [paragraph(text("Thursday")), paragraph(text("works."))];
    const waiting = (own: string, app: "claude" | null = "claude") =>
        chatRow(chat({ bodyText: "older" }), "me", words, own, { body, app });
    expect(waiting("")).toMatchObject({
        from: words.draft,
        text: "Thursday works.",
        draft: true,
        viaApp: "claude",
    });
    expect(waiting("", null).viaApp).toBeFalsy();
    expect(waiting("My own")).toMatchObject({ text: "My own", draft: true });
    expect(waiting("My own")).not.toHaveProperty("viaApp");
});

test("the name: the other person, oneself, the members, the title", () => {
    expect(row(null, { kind: 1, title: "", dmPartner: ben }).name).toBe("Ben Okafor");
    const me = { userId: "me", userName: "Mika" };
    expect(row(null, { kind: 1, dmPartner: me }).name).toBe("Mika (you)");
    const members = [
        { userId: "me", user: me },
        { userId: "ben", user: ben },
        { userId: "c", user: { userName: "Clara" } },
    ];
    expect(row(null, { kind: 4, title: "", members }).name).toBe("Ben Okafor, Clara");
    expect(row(null).name).toBe("Front desk");
    expect(row(null, { title: "" }).name).toBe("Chat");
});

test("who wrote it: not needed in a direct message, a first name in a group", () => {
    expect(row({}).from).toBe("Ben");
    expect(row({}, { kind: 1, dmPartner: ben }).from).toBeNull();
    expect(row({ sender: { userId: "me", userName: "Mika" } }, { kind: 1 }).from).toBe("You");
    expect(row({ sender: null }).from).toBeNull();
    expect(row({ sender: { ...ben, isSystemUser: true } }).from).toBeNull();
});

test("mentions, references, links and emoji read as text", () => {
    const body = [
        paragraph(
            { type: "mention", props: { userId: "me", userName: "Mika" } },
            text(" see "),
            {
                type: "hashTask",
                props: { displayId: "KSK-7", title: "Print test", taskId: "7" },
            },
            text(" and "),
            { type: "link", href: "https://example.com", content: [text("this page")] },
            { type: "customEmoji", props: { name: "party", url: "x" } }
        ),
        paragraph(),
        paragraph({ type: "hashNote", props: {} }),
        paragraph(text("a third line")),
    ];
    expect(row({ body }).text).toBe("@Mika see #KSK-7 · Print test and this page:party:\n#note");
});

test("pictures and files are named, with the words after them", () => {
    const image = { type: "image", props: { url: "https://example.com/a.png" } };
    expect(row({ body: [paragraph(), image, image, image], bodyText: "" })).toMatchObject({
        media: "image",
        text: "3 photos",
    });
    expect(row({ body: [image, paragraph(text("Look"))] }).text).toBe("Photo\nLook");
    const gif = { type: "image", props: { url: "https://example.com/a.gif?x=1" } };
    expect(row({ body: [gif] })).toMatchObject({ media: "gif", text: "GIF" });
    // Indented under a line, in either order.
    const nested = { ...paragraph(), children: [image, image] };
    expect(row({ body: [nested], bodyText: "" }).text).toBe("2 photos");
    // Words first: they are the preview.
    expect(row({ body: [paragraph(text("Look")), image] })).toMatchObject({
        media: null,
        text: "Look",
    });
});

test("a task card and a deleted message", () => {
    expect(row({ taskId: 5, body: [], bodyText: "KSK-5 Print test" }).text).toBe(
        "KSK-5 Print test"
    );
    expect(row({ deletedAt: "2026-01-01T00:00:00Z", bodyText: "gone" }).text).toBe("");
});

test("a body that is not what it should be never breaks a row", () => {
    const bodies = [
        null,
        "text",
        {},
        [null, 5, "x", { type: "paragraph", content: [null, 7, { type: "constructor" }] }],
        [{ type: "toString", content: { a: 1 }, children: "no" }],
        [paragraph({ type: "mention", props: { userName: 5 } })],
    ];
    for (const body of bodies) expect(row({ body, bodyText: "" }).text).toBe("");
    expect(previewOf([{ type: "new-block", content: "plain words" }], words.refs).lines).toEqual([
        "plain words",
    ]);
});

test("where all lines are shown, a list keeps its mark and more is said", () => {
    const item = (text: string) => ({ type: "bulletListItem", content: text });
    const message = {
        body: [paragraph("Two things are left"), item("Print the signs"), item("Test the reader")],
        bodyText: "",
    } as unknown as Parameters<typeof messageLine>[0];
    expect(messageLine(message, words, { whole: true }).text).toBe(
        "Two things are left\n• Print the signs…"
    );
    expect(messageLine(message, words).text).toBe("Two things are left\nPrint the signs");
});

test("unread, as many as the server counts", () => {
    expect(row({}).unread).toBeNull();
    expect(row({}, { unreadCount: 7, mentionedAt: 3 })).toMatchObject({
        unread: "7",
        mentioned: true,
    });
    expect(row({}, { unreadCount: 100 }).unread).toBe("99+");
});

test("a text typed and not sent is what the row says", () => {
    const drafted = chatRow(chat({ bodyText: "older" }), "me", words, "half a sen");
    expect(drafted).toMatchObject({ from: "Draft", text: "half a sen", draft: true, media: null });
    expect(row({}).draft).toBe(false);
});

test("the filters", () => {
    const passing = (kind: number, unreadCount = 0) =>
        Object.entries(FILTERS)
            .filter(([, passes]) => passes(chat(null, { kind, unreadCount })))
            .map(([name]) => name);
    expect(passing(1, 1)).toEqual(["all", "unread", "direct"]);
    expect(passing(2)).toEqual(["all", "groups"]);
    expect(passing(3)).toEqual(["all", "projects"]);
    expect(passing(4)).toEqual(["all", "groups"]);
});

test("times: today, yesterday, this week, before", () => {
    const now = new Date(2026, 5, 10, 8, 0).getTime();
    const times = createTimes("en-GB", false, {
        today: "Today",
        yesterday: "Yesterday",
        tomorrow: "Tomorrow",
    });
    const short = (...date: [number, number, number, number, number]) =>
        times.short(new Date(...date).getTime(), now);
    expect(short(2026, 5, 10, 7, 38)).toBe("7:38");
    expect(short(2026, 5, 9, 23, 59)).toBe("Yesterday");
    expect(short(2026, 5, 5, 12, 0)).toBe("Fri");
    expect(short(2026, 4, 2, 12, 0)).toBe("2 May");
    expect(short(2025, 4, 2, 12, 0)).toBe("2 May 2025");
    expect(times.moment(new Date(2026, 5, 9, 9, 38).getTime(), now)).toBe("Yesterday 9:38");
    const sent = Date.UTC(2026, 5, 10, 8, 0);
    const words = { today: "Today", yesterday: "Yesterday", tomorrow: "Tomorrow" };
    const there = createTimes("en-GB", false, words, "Asia/Tokyo").clock(sent);
    const here = createTimes("en-GB", false, words, "Europe/London").clock(sent);
    expect([there, here]).toEqual(["17:00", "9:00"]);
    expect(createTimes("en-GB", false, words, "Not/AZone").clock(sent)).toMatch(/:00$/);
    const ja = createTimes("ja-JP", false, {
        today: "Today",
        yesterday: "昨日",
        tomorrow: "明日",
    });
    expect(ja.short(new Date(2026, 4, 2).getTime(), now)).toBe("5月2日");
});

test("the heading of a day", () => {
    const now = new Date(2026, 5, 10, 8, 0).getTime();
    const times = createTimes("en-GB", false, {
        today: "Today",
        yesterday: "Yesterday",
        tomorrow: "Tomorrow",
    });
    const day = (...date: [number, number, number]) =>
        times.day(new Date(...date, 23, 59).getTime(), now);
    expect(day(2026, 5, 10)).toBe("Today");
    expect(day(2026, 5, 9)).toBe("Yesterday");
    expect(day(2026, 5, 8)).toMatch(/^Monday,? 8 June$/);
    expect(day(2025, 5, 8)).toMatch(/^Sunday,? 8 June 2025$/);
});
