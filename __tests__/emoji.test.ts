import {
    listed,
    nameOf,
    quickReactions,
    QUICK_REACTIONS,
    readTeamEmoji,
    searchEmoji,
    teamChoices,
    usedEmoji,
    withWords,
} from "@shared/emoji";
import { createEmoji } from "@shared/emoji-store";
import { compose, editable } from "@shared/compose";
import { readBody } from "@shared/body";

const refs = { note: "Note", chat: "Chat", project: "Project" };

const sections = listed({
    categories: [{ id: "people", emojis: ["+1", "grinning", "heart", "missing"] }],
    emojis: {
        "+1": {
            id: "+1",
            name: "Thumbs Up",
            keywords: ["yes", "like"],
            skins: [{ native: "👍" }, { native: "👍🏽" }],
        },
        grinning: {
            id: "grinning",
            name: "Grinning Face",
            keywords: ["happy"],
            skins: [{ native: "😀" }],
        },
        heart: { id: "heart", name: "Red Heart", keywords: ["love"], skins: [{ native: "❤️" }] },
    },
});

test("the list has each emoji once, with its skin colors and words", () => {
    expect(sections[0]!.choices.map((one) => one.value)).toEqual(["👍", "😀", "❤️"]);
    expect(sections[0]!.choices[0]!.tones).toEqual(["👍", "👍🏽"]);
    expect(sections[0]!.choices[1]!.tones).toBeUndefined();
});

test("search finds by name, keyword, shortcode and the character itself", () => {
    const found = (query: string) => searchEmoji(sections, query).map((one) => one.value);
    expect(found("thumb")).toEqual(["👍"]);
    expect(found("+1")).toEqual(["👍"]);
    expect(found(":grinning:")).toEqual(["😀"]);
    expect(found("LOVE")).toEqual(["❤️"]);
    expect(found("❤️")).toEqual(["❤️"]);
    expect(found("zzz")).toEqual([]);
    expect(found("  ")).toEqual([]);
    // A whole word comes before the start of one.
    const team = teamChoices([
        { name: "happier", url: "u", builtIn: false },
        { name: "very_happy", url: "u", builtIn: false },
    ]);
    expect(searchEmoji([{ id: "team", choices: team }], "happy").map((one) => one.value)).toEqual([
        ":very_happy:",
    ]);
    expect(searchEmoji([{ id: "team", choices: team }], "happ").map((one) => one.value)).toEqual([
        ":happier:",
        ":very_happy:",
    ]);
});

test("the team's own emoji come before the built-in ones, and odd rows are left out", () => {
    const team = readTeamEmoji({
        teamEmoji: [
            { name: "zzz", url: "https://a/z.png", isDefault: false },
            { name: "aaa", url: "https://a/a.png", isDefault: true },
            { name: "Bad Name", url: "https://a/b.png" },
            { name: "nourl" },
            null,
        ],
    });
    expect(teamChoices(team).map((one) => one.value)).toEqual([":zzz:", ":aaa:"]);
    expect(readTeamEmoji(null)).toEqual([]);
    expect(nameOf(":zzz:")).toBe("zzz");
    expect(nameOf("👍")).toBeNull();
});

test("the quick reactions are the web's choice, filled up to the phone's row", () => {
    expect(quickReactions(null)).toEqual(QUICK_REACTIONS);
    expect(quickReactions(["✅", "👍", ":party:"])).toEqual(["✅", "👍", ":party:", "🎉", "❤️"]);
    expect(quickReactions([5, "", "x".repeat(65)])).toEqual(QUICK_REACTIONS);
});

test("what was used last is offered first, once", () => {
    expect(usedEmoji(["a", "b"], "b")).toEqual(["b", "a"]);
    expect(usedEmoji(Array.from({ length: 30 }, String), "new")).toHaveLength(24);
});

test("a team emoji goes into the body as the web writes it, and comes back to edit", () => {
    const party = { name: "party", url: "https://api.example/media/team_emoji/p.png" };
    const typed = "Yes :party: :unknown: at 10:30";
    const { body } = compose(typed, [], [party])!;
    expect((body as { content: unknown[] }[])[0]!.content).toEqual([
        { type: "text", text: "Yes ", styles: {} },
        { type: "customEmoji", props: party },
        { type: "text", text: " :unknown: at 10:30", styles: {} },
    ]);
    const back = editable(body, refs)!;
    expect(back).toEqual({ text: typed, people: [], emoji: [party] });
    expect(compose(back.text, back.people, back.emoji)!.body).toEqual(body);
    const [block] = readBody(body, refs);
    expect(block!.kind === "text" && block!.content[1]).toEqual({
        text: ":party:",
        picture: party,
    });
});

test("an address keeps its colons, and a name with a colon stays a name", () => {
    const party = { name: "party", url: "u" };
    const { body } = compose("https://a.example/:party: ok", [], [party])!;
    expect(JSON.stringify(body)).not.toContain("customEmoji");
});

function memory() {
    const marks = new Map<string, string>();
    return {
        marks,
        mark: async (key: string) => marks.get(key) ?? null,
        setMark: async (key: string, value: string) => void marks.set(key, value),
    };
}

const answer = { teamEmoji: [{ name: "party", url: "https://a/p.png", isDefault: false }] };

test("the catalog and the quick reactions are kept for the next start without a connection", async () => {
    const store = memory();
    const server = {
        team: jest.fn(async () => answer as unknown),
        settings: jest.fn(async () => ({ ui_settings: { quickReactions: ["✅"] } }) as unknown),
    };
    const first = createEmoji({ store, server });
    await first.open();
    await first.refresh();
    first.used("🙏");
    expect(first.get().team).toEqual([{ name: "party", url: "https://a/p.png", builtIn: false }]);
    expect(first.get().quick[0]).toBe("✅");

    const next = createEmoji({ store, server: null });
    await next.open();
    expect(next.get()).toEqual(first.get());
    expect(next.get().recent).toEqual(["🙏"]);
});

test("it asks again only after a while, or after a failure", async () => {
    let time = 0;
    const server = {
        team: jest.fn(async () => answer as unknown),
        settings: jest.fn(async () => ({ ui_settings: {} }) as unknown),
    };
    const emoji = createEmoji({ store: memory(), server, now: () => time });
    await emoji.refresh();
    await emoji.refresh();
    expect(server.team).toHaveBeenCalledTimes(1);
    time += 11 * 60_000;
    server.team.mockRejectedValueOnce(new Error("offline"));
    await emoji.refresh();
    // The one that is kept stays.
    expect(emoji.get().team).toHaveLength(1);
    await emoji.refresh();
    expect(server.team).toHaveBeenCalledTimes(3);
});

test("an answer that is not the catalog takes nothing away", async () => {
    const store = memory();
    const server = {
        team: jest.fn(async () => answer as unknown),
        settings: jest.fn(async () => null as unknown),
    };
    let time = 0;
    const emoji = createEmoji({ store, server, now: () => time });
    await emoji.refresh();
    time += 11 * 60_000;
    server.team.mockResolvedValueOnce({ detail: "?" });
    await emoji.refresh();
    expect(emoji.get().team).toHaveLength(1);
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const emojiMart = () => listed(require("@emoji-mart/data"));

test("Japanese words find the emoji, typed in either kana, and English still does", () => {
    const sections = withWords(emojiMart(), require("@/features/emoji/japanese.json"));
    const found = (query: string) => searchEmoji(sections, query).map((choice) => choice.value);
    expect(found("笑顔")).toContain("😄");
    // As the keyboard gives it before it is converted, and after.
    expect(found("すまいる")).toContain("😄");
    expect(found("スマイル")).toContain("😄");
    // Half width, as some keyboards write it.
    expect(found("ｽﾏｲﾙ")).toContain("😄");
    // An emoji that is written with the mark for its picture form.
    expect(found("はーと")).toContain("❤️");
    expect(found("smile")).toContain("😄");
});

test("every emoji of the list has Japanese words: run scripts/emoji-japanese.mjs after a new list", () => {
    const words = require("@/features/emoji/japanese.json") as Record<string, string>;
    const without = emojiMart()
        .flatMap((section) => section.choices)
        .filter((choice) => !words[choice.value.replaceAll("\uFE0F", "")]);
    expect(without).toEqual([]);
});
