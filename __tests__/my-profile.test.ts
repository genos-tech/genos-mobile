import { ApiError, createApi, type Transport } from "@shared/api";
import { formBody } from "@shared/form-body";
import {
    createMyProfile,
    joinStatus,
    lastMoment,
    lengthOf,
    splitStatus,
    statusEnd,
    statusNow,
} from "@shared/my-profile";
import { createProfilePictures } from "@shared/profile-pictures";
import { Session, SESSION_KEYS } from "@shared/session";

import { grant, setup } from "./helpers/fake-session";

test.each([
    ["🌴 On Holiday", "🌴", "On Holiday"],
    ["✈️ Traveling", "✈️", "Traveling"],
    ["👩🏽‍💻 Pairing", "👩🏽‍💻", "Pairing"],
    ["🇯🇵 Tokyo", "🇯🇵", "Tokyo"],
    ["🏴󠁧󠁢󠁳󠁣󠁴󠁿 Glasgow", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "Glasgow"],
    ["1️⃣ First things first", "1️⃣", "First things first"],
    ["🏡", "🏡", ""],
    ["2 days off", "", "2 days off"],
    ["#1 fan", "", "#1 fan"],
    ["休暇中 🌴", "", "休暇中 🌴"],
    ["", "", ""],
])("the status %s is an emoji and words", (status, emoji, text) => {
    expect(splitStatus(status)).toEqual({ emoji, text });
    expect(joinStatus(emoji, text)).toBe(status);
});

test("an emoji of one sign counts as one, as on the server", () => {
    expect(lengthOf("🌴 a")).toBe(3);
});

test("a status ends when the web app says that it does", () => {
    const at = (...parts: [number, number, number, number, number]) =>
        new Date(...parts).getTime();
    const wednesday = at(2026, 11, 23, 15, 30);
    expect(statusEnd("never", wednesday)).toBeNull();
    expect(statusEnd("minutes", wednesday)).toBe(at(2026, 11, 23, 16, 0));
    expect(statusEnd("hour", wednesday)).toBe(at(2026, 11, 23, 16, 30));
    expect(statusEnd("hours", wednesday)).toBe(at(2026, 11, 23, 19, 30));
    expect(statusEnd("today", wednesday)).toBe(at(2026, 11, 24, 0, 0));
    // The end of Friday; on a Friday that is today, and at the weekend the next one.
    expect(statusEnd("week", wednesday)).toBe(at(2026, 11, 26, 0, 0));
    expect(statusEnd("week", at(2026, 11, 25, 9, 0))).toBe(at(2026, 11, 26, 0, 0));
    expect(statusEnd("week", at(2026, 11, 26, 9, 0))).toBe(at(2027, 0, 2, 0, 0));
});

test("a status is over when its time is", () => {
    expect(statusNow({ status: "Away", statusUntil: null }, 100)).toBe("Away");
    expect(statusNow({ status: "Away", statusUntil: 101 }, 100)).toBe("Away");
    expect(statusNow({ status: "Away", statusUntil: 100 }, 100)).toBe("");
    expect(statusNow(null, 100)).toBe("");
});

/** By the parser that Node has. The types here are those of React Native, which has none. */
const readForm = async (type: string, body: unknown) =>
    (await new Response(body as BodyInit, {
        headers: { "Content-Type": type },
    }).formData()) as unknown as Map<string, unknown>;

test("a file goes into a form as the server reads one", async () => {
    const bytes = new Uint8Array([0, 255, 13, 10, 45, 45]);
    const { type, body } = formBody(
        { team_id: "t1" },
        { field: "picture", name: "私.png", mime: "image/png", bytes }
    );
    const form = await readForm(type, body);
    expect(form.get("team_id")).toBe("t1");
    const file = form.get("picture") as File;
    expect([file.name, file.type]).toEqual(["私.png", "image/png"]);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
});

test("a name of a file cannot add a field of its own", async () => {
    const name = 'a"\r\nContent-Disposition: form-data; name="team_id"\r\n\r\nother.png';
    const { type, body } = formBody(
        {},
        { field: "picture", name, mime: "image/png\r\nX: 1", bytes: new Uint8Array([1]) }
    );
    const form = await readForm(type, body);
    expect([...form.keys()]).toEqual(["picture"]);
});

const row = { userId: "me", userName: "Mika Lund", role: "Designer", customStatus: "" };

/** What the app sends, and the list of the team before and after. */
async function profile(answers: { status: number; body?: unknown }[]) {
    const sent: { url: string; method: string; type?: string; body: unknown }[] = [];
    const send: Transport = async (url, { method, headers, body }) => {
        sent.push({
            url: new URL(url).pathname,
            method,
            type: headers["Content-Type"],
            body: typeof body === "string" ? JSON.parse(body) : body,
        });
        const answer = answers.shift()!;
        return { status: answer.status, json: async () => answer.body ?? {} };
    };
    const api = createApi({ base: "https://api.example.test", send, token: async () => "a" });
    const kept = new Map<string, string>();
    const people = createProfilePictures({
        store: {
            mark: async (key) => kept.get(key) ?? null,
            setMark: async (key, value) => void kept.set(key, value),
        },
        api,
        teamId: "t1",
    });
    answers.unshift({ status: 200, body: { data: { members: [row] } } });
    await people.refresh();
    sent.length = 0;
    const onName = jest.fn();
    const onChanged = jest.fn();
    const mine = createMyProfile({ api, userId: "me", people, onName, onChanged });
    return { mine, people, sent, onName, onChanged, kept };
}

test("only what was changed is sent, and every screen has it at once", async () => {
    const { mine, people, sent, onName, onChanged, kept } = await profile([
        { status: 200 },
        { status: 200 },
        { status: 200 },
    ]);
    const until = Date.UTC(2026, 11, 26, 12);
    await mine.save({ status: "🌴 On Holiday", statusUntil: until });
    expect(sent).toEqual([
        {
            url: "/api/v2/user/profile/",
            method: "PUT",
            type: "application/json",
            body: {
                user_id: "me",
                custom_status: "🌴 On Holiday",
                custom_status_expiry: "2026-12-26T12:00:00.000Z",
            },
        },
    ]);
    expect(people.person("me")).toMatchObject({
        name: "Mika Lund",
        title: "Designer",
        status: "🌴 On Holiday",
        statusUntil: until,
    });
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(onName).not.toHaveBeenCalled();
    // An empty text and no time clear it.
    await mine.save({ status: "", statusUntil: null });
    expect(sent[1]!.body).toEqual({
        user_id: "me",
        custom_status: "",
        custom_status_expiry: null,
    });
    await mine.save({ name: "Mika L." });
    expect(onName).toHaveBeenCalledWith("Mika L.");
    await new Promise((done) => setTimeout(done, 0));
    // Also after the next start, without a connection.
    expect([...kept.values()].join()).toContain("Mika L.");
    await mine.save({});
    expect(sent).toHaveLength(3);
});

test("what was not saved is not shown as if it were", async () => {
    const { mine, people, onChanged, onName } = await profile([{ status: 503 }]);
    await expect(mine.save({ name: "Mika L." })).rejects.toEqual(new ApiError("server"));
    expect(people.person("me")?.name).toBe("Mika Lund");
    expect(onChanged).not.toHaveBeenCalled();
    expect(onName).not.toHaveBeenCalled();
});

test("a new picture is a form, and is shown under the address that the server gives it", async () => {
    const path = "user_profiles/me/2.jpg?v=9";
    const { mine, people, sent } = await profile([
        { status: 200, body: { profile_image_file_name: path } },
        { status: 200, body: {} },
    ]);
    const file = { name: "profile.jpg", mime: "image/jpeg", bytes: new Uint8Array([1, 2]) };
    await mine.savePicture(file);
    expect(sent[0]).toMatchObject({ url: "/api/v2/user/profile/image/", method: "PUT" });
    const form = await readForm(sent[0]!.type!, sent[0]!.body);
    expect((form.get("user_profile_image") as File).size).toBe(2);
    expect(people.of("me")).toBe(path);
    await expect(mine.savePicture(file)).rejects.toEqual(new ApiError("server"));
    expect(people.of("me")).toBe(path);
});

test("a list that was asked for before the change does not undo it", async () => {
    let answer = (_: unknown) => {};
    const people = createProfilePictures({
        store: { mark: async () => null, setMark: async () => {} },
        api: { get: () => new Promise((resolve) => (answer = resolve)) } as never,
        teamId: "t1",
    });
    const asking = people.refresh();
    await new Promise((done) => setTimeout(done, 0));
    people.change("me", { status: "🏡 WFH" });
    answer({ data: { members: [row] } });
    await asking;
    expect(people.person("me")?.status).toBe("🏡 WFH");
});

test("the end of a day is shown as its last minute", () => {
    const midnight = new Date(2026, 11, 27).getTime();
    expect(lastMoment(midnight)).toBe(midnight - 60_000);
    expect(lastMoment(midnight + 60_000)).toBe(midnight + 60_000);
});

test("the sign-in keeps the new name, also after the next start", async () => {
    const { session, store, server } = setup();
    await session.rename("Nobody");
    expect(session.state.status).not.toBe("signed-in");
    await session.start(grant);
    await session.rename("Mika L.");
    expect(session.state).toMatchObject({ account: { name: "Mika L." } });
    expect(store.values.get(SESSION_KEYS.account)).toContain("Mika L.");
    const next = new Session(store, server);
    await next.restore();
    expect(next.state).toMatchObject({ account: { ...grant.account, name: "Mika L." } });
});
