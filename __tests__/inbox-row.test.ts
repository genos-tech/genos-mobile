import { ar } from "@/i18n/ar";
import { en } from "@/i18n/en";
import { es } from "@/i18n/es";
import { fr } from "@/i18n/fr";
import { hi } from "@/i18n/hi";
import { ja } from "@/i18n/ja";
import { zh } from "@/i18n/zh";
import {
    activityRow,
    type ChatNames,
    questionTarget,
    requestRow,
    spoken,
    targetOf,
} from "@shared/inbox-row";
import { toFeed, toItem, toQuestion } from "@shared/inbox-server";

import { activity, item, question } from "./helpers/inbox";

const names: ChatNames = {
    name: (id) => (id === "c1" ? "Kiosk launch" : null),
    ofProject: (id) => (id === 4 ? "c1" : null),
};
type Row = Record<string, unknown>;
const row = (entry: Row, words = en) =>
    activityRow(
        ("itemId" in entry ? toItem(entry) : toFeed(entry))!,
        words.inbox.words,
        words.chats.row,
        names,
        "me"
    );
const says = (entry: Row, words = en) => spoken(row(entry, words).sentence);
const message = (over: Row) => ({ ...(activity("x").message as Row), ...over });
const thread = { isThreadReply: true, threadRootId: "root" };

test("a mention names the chat, and opens it", () => {
    const { sentence, text, target, picture } = row(activity("a"));
    expect(sentence).toEqual({
        before: "",
        name: "Ben Okafor",
        after: " mentioned you in Kiosk launch",
    });
    expect([text, target, picture]).toEqual([
        "Words of a",
        { app: { screen: "chat", id: "c1" } },
        { person: "Ben Okafor", userId: "ben" },
    ]);
    expect(says(activity("a", { channelId: "direct" }))).toBe("Ben Okafor mentioned you");
    expect(says(activity("a"), ja)).toBe("Ben Okafor がKiosk launchであなたをメンション");
});

test("a reply opens its thread; a comment opens its task at the comment", () => {
    const reply = activity("a", { activityType: 1, message: message(thread) });
    expect(says(reply)).toBe("Ben Okafor replied to your message");
    expect(row(reply).target).toEqual({ thread: { chatId: "c1", rootId: "root" } });

    const comment = activity("a", {
        activityType: 1,
        message: message({
            ...thread,
            taskId: 207,
            displayId: "KSK-207",
            metadata: { taskCommentId: 31 },
        }),
    });
    expect(says(comment)).toBe("Ben Okafor commented on KSK-207");
    expect(row(comment).target).toEqual({ app: { screen: "task", id: "207", commentId: "31" } });
    // For someone who can open the task, but not the chat it is in.
    const outside = { ...comment, meta: { taskUrl: "/workspace/tasks/project/4/task/207" } };
    expect(row(outside).target).toEqual({ app: { screen: "task", id: "207", commentId: "31" } });
    const madeUp = activity("a", { meta: { taskUrl: "https://example.test/task/207" } });
    expect(row(madeUp).target).toEqual({ app: { screen: "chat", id: "c1" } });
});

test("what happened outside a chat: tasks and notes", () => {
    const outside = { channelId: null, message: null };
    const task = { displayId: "KSK-207", taskId: 207, firstLineContent: "Danish too" };
    const on = (surfaceType: number, meta: Row, activityType = 3) =>
        activity("a", { ...outside, surfaceType, meta, activityType });
    expect(says(on(5, task))).toBe("Ben Okafor mentioned you in KSK-207");
    expect(row(on(5, task)).text).toBe("Danish too");
    expect(says(on(5, { ...task, isComment: true }, 1))).toBe("Ben Okafor commented on KSK-207");
    expect(says(on(5, { ...task, taskClosed: true }, 1))).toBe("Ben Okafor closed KSK-207");
    // The flag is what the server sends; the type of its own is not in use yet.
    const card = {
        message: message({ taskId: 207, displayId: "KSK-207" }),
        meta: { taskAssign: true },
    };
    expect(says(activity("a", card))).toBe("Ben Okafor assigned KSK-207 to you");
    const own = { ...card, actor: { userId: "me", userName: "Mika" } };
    expect(says(activity("a", own))).toBe("KSK-207 was assigned to you");
    expect(row(activity("a", card)).target).toEqual({ app: { screen: "task", id: "207" } });
    expect(says(on(5, task, 4))).toBe("Ben Okafor assigned KSK-207 to you");
    const note = { noteId: 12, noteTitle: "Demo script" };
    expect(says(on(6, note))).toBe("Ben Okafor mentioned you in Demo script");
    expect([6, 7, 8].map((surface) => row(on(surface, note)).target)).toEqual(
        ["personal", "task", "chat"].map((kind) => ({ app: { screen: "note", id: "12", kind } }))
    );
});

test("a task that a rule moved says so, and shows no person", () => {
    // As the server writes it: an assignment's row on the task's card, the rule's owner as actor.
    const card = message({ taskId: 207, displayId: "KSK-207", bodyText: "Fix the login page" });
    const meta = { taskAssign: true, ruleMove: true };
    const moved = activity("a", { message: { ...card, body: [] }, meta });
    expect(row(moved)).toMatchObject({
        sentence: { before: "A rule moved your task", name: "", after: "" },
        picture: "genos",
        text: "Fix the login page",
        target: { app: { screen: "task", id: "207" } },
    });
    expect(says(moved, ja)).toBe("ルールによりタスクが移動されました");
    // A real assignment on the same card reads as before.
    const given = activity("a", { message: card, meta: { taskAssign: true } });
    expect(says(given)).toBe("Ben Okafor assigned KSK-207 to you");
    expect(row(given).picture).toEqual({ person: "Ben Okafor", userId: "ben" });
});

test("every language has the words of a rule's move", () => {
    const moved = activity("a", {
        message: message({ taskId: 207, displayId: "KSK-207" }),
        meta: { taskAssign: true, ruleMove: true },
    });
    const all = [ar, en, es, fr, hi, ja, zh].map((words) => says(moved, words as typeof en));
    expect(new Set(all).size).toBe(7);
    expect(all.every((sentence) => sentence && !sentence.includes("Ben"))).toBe(true);
});

test("a task is named by its title when the server sends it, cut when long", () => {
    const on = (meta: Row) =>
        activity("a", {
            channelId: null,
            message: null,
            surfaceType: 5,
            activityType: 1,
            meta: { displayId: "KSK-207", taskId: 207, isComment: true, ...meta },
        });
    expect(says(on({ taskTitle: "Hours" }))).toBe("Ben Okafor commented on Hours");
    expect(says(on({ taskTitle: "" }))).toBe("Ben Okafor commented on KSK-207");
    const long = says(on({ taskTitle: "Opening hours ".repeat(8) }));
    expect(long).toMatch(/^Ben Okafor commented on Opening hours .*…$/);
    expect(long.length).toBeLessThanOrEqual("Ben Okafor commented on ".length + 48);
});

test("a reaction, a photo, a deleted message and a person who left", () => {
    expect(says(activity("a", { activityType: 2, meta: { emoji: "🎉" } }))).toBe(
        "Ben Okafor reacted 🎉 to your message"
    );
    const photo = message({ body: [{ type: "image", props: { url: "/a.png" } }], bodyText: "" });
    expect(row(activity("a", { message: photo })).text).toBe("Photo");
    const deleted = message({ deletedAt: "2026-12-24T08:00:00Z" });
    expect(row(activity("a", { message: deleted })).text).toBe("");
    expect(says(activity("a", { actor: null }))).toBe("Someone mentioned you in Kiosk launch");
});

test("a row written through an AI app says which, and no other row changes", () => {
    const through = (via: unknown) => activity("a", { meta: { via } });
    expect(row(through({ kind: "oauth", app: "claude" })).via).toBe("via Claude");
    expect(row(through({ kind: "api_key", app: "chatgpt" }), ja).via).toBe("ChatGPT 経由");
    expect(row(through({ kind: "oauth", app: "claude" })).viaApp).toBe("claude");
    for (const via of [undefined, null, {}, { kind: "oauth" }, { app: "toString" }, { app: 7 }]) {
        expect(row(through(via))).not.toHaveProperty("via");
    }
});

test("what the person's own AI app wrote is said of the app, as the push says it", () => {
    const own = (via: unknown, over: Row = {}) =>
        activity("a", { actor: { userId: "me", userName: "Mika" }, meta: { via }, ...over });
    const claude = row(own({ kind: "oauth", app: "claude" }));
    expect(spoken(claude.sentence)).toBe("Claude mentioned you in Kiosk launch");
    expect(claude.picture).toEqual({ ai: "claude" });
    // Named already, so nothing says it twice.
    expect(claude).not.toHaveProperty("via");
    expect(claude).not.toHaveProperty("viaApp");
    const unknown = row(own({ kind: "api_key" }));
    expect(spoken(unknown.sentence)).toBe("Your AI app mentioned you in Kiosk launch");
    expect(unknown.picture).toBe("app");
    // By hand it is the person, and so is another person's app.
    expect(says(own(undefined))).toBe("Mika mentioned you in Kiosk launch");
    const theirs = activity("a", { meta: { via: { kind: "oauth", app: "claude" } } });
    expect(says(theirs)).toBe("Ben Okafor mentioned you in Kiosk launch");
});

test("a close that no person made is Genos's, with its mark", () => {
    const closed = activity("a", {
        channelId: null,
        message: null,
        actor: null,
        activityType: 1,
        surfaceType: 5,
        meta: { taskClosed: true, closedByPrMerge: true, displayId: "KSK-207", taskId: 207 },
    });
    expect(says(closed)).toBe("Genos closed KSK-207");
    expect(says(closed, ja)).toBe("Genos が KSK-207 をクローズ");
    expect(row(closed).picture).toBe("genos");
});

test("a name or a text is never taken for a part of the sentence", () => {
    const odd = { userId: "x", userName: "{place} $& {name}" };
    expect(says(activity("a", { actor: odd }))).toBe(
        "{place} $& {name} mentioned you in Kiosk launch"
    );
});

test("reminders say what they are about, and open it", () => {
    const reminder = (optionals: Row) => item(1, 9, { itemOptionals: optionals, itemBody: null });
    const todo = reminder({
        kind: "todo_reminder",
        preview: "Call",
        href: "/workspace/todo/2026-12-24/item/5",
    });
    expect(row(todo)).toMatchObject({
        picture: "bell",
        text: "Call",
        target: { app: { screen: "todo", id: "5" } },
    });
    expect(says(todo)).toBe("Reminder for this to-do");
    const from = { kind: "message_reminder", sender_name: "Ben" };
    const chat = "/workspace/chat/gm/c1/thread/root/message/m1";
    expect(says(reminder(from))).toBe("Reminder for Ben’s message");
    expect(row(reminder({ ...from, href: chat })).target).toEqual({
        thread: { chatId: "c1", rootId: "root" },
    });
    expect(says(reminder({ ...from, subject: "task_comment" }))).toBe(
        "Reminder for Ben’s comment"
    );
    // As the server writes it: after "thread" comes the task.
    const comment = "/workspace/chat/pm/c1/thread/207/comment/31";
    expect(row(reminder({ ...from, subject: "task_comment", href: comment })).target).toEqual({
        app: { screen: "task", id: "207", commentId: "31" },
    });
    const task = { kind: "task_reminder", href: "/workspace/tasks/project/4/task/207" };
    expect(row(reminder(task)).target).toEqual({
        app: { screen: "task", id: "207", projectId: "4" },
    });
    expect(says(reminder({ ...task, is_milestone: true }))).toBe("Reminder for this milestone");
});

test("only the site's own pages are opened", () => {
    expect(targetOf("https://example.test/")).toEqual({ web: "/workspace/inbox" });
    expect(targetOf("//example.test/workspace/")).toEqual({ web: "/workspace/inbox" });
    expect(targetOf("")).toEqual({ web: "/workspace/inbox" });
    expect(targetOf("/workspace/tasks/project/4/milestone/9")).toEqual({
        web: "/workspace/tasks/project/4/milestone/9",
    });
});

test("reports, digests and notices", () => {
    const report = item(1, 10, {
        itemBody: { title: "Morning report", text: "**2 tasks** are late" },
    });
    expect(row(report)).toMatchObject({ picture: "genos", text: "2 tasks are late" });
    expect(says(report)).toBe("Morning report");
    expect(says(item(1, 6, { itemBody: { title: "Your Genos digest", text: "x" } }))).toBe(
        "Genos digest"
    );
    const notice = item(1, 0, { itemOptionals: { project_id: 4 } });
    expect(row(notice)).toMatchObject({
        picture: { person: "Clara Jensen" },
        target: { app: { screen: "chat", id: "c1" } },
    });
    expect(says(notice)).toBe("Notice 1");
    expect(row(item(1, 0, { sender: null })).target).toEqual({ web: "/workspace/inbox" });
});

test("requests name the person and the thing, also older ones without a sender", () => {
    const ask = (type: number, over: Row, words = en) =>
        requestRow(toItem(item(1, type, over))!, words.inbox.words, words.chats.row, names);
    const note = ask(4, {
        itemOptionals: { note_title: "Demo script", note_type: 2, note_id: 7 },
    });
    expect(spoken(note.sentence)).toBe("Clara Jensen wants access to your note");
    expect(note).toMatchObject({
        about: "Demo script",
        target: { app: { screen: "note", id: "7", kind: "task" } },
    });
    const old = {
        sender: null,
        itemBody: [
            {
                type: "paragraph",
                content: [
                    { type: "mention", props: { userId: "ben", userName: "Ben" } },
                    { type: "text", text: " wants to join " },
                    { type: "text", text: "Kiosk launch", styles: { bold: true } },
                ],
            },
        ],
    };
    const project = ask(2, old, ja);
    expect(spoken(project.sentence)).toBe("Ben がプロジェクトへの参加を希望しています");
    expect(project.about).toBe("Kiosk launch");
    const claim = ask(5, {
        itemBody: { title: "Aiko asks to own the team", text: "7 days left" },
    });
    expect(spoken(claim.sentence)).toBe("Aiko asks to own the team");
    expect(claim).toMatchObject({ about: "7 days left", target: null });
});

test("a question opens its comment, and takes the recommended option from the server", () => {
    const why = "80 mm: it fits the till";
    const asked = toQuestion(question(31, { recommendation: why, recommended_option: "80 mm" }))!;
    expect(questionTarget(asked)).toEqual({ app: { screen: "task", id: "198", commentId: "31" } });
    expect(asked).toMatchObject({ recommendation: why, recommendedOption: "80 mm" });
    // Not sure, or a server that does not say: the phone does not guess.
    for (const recommended_option of [null, undefined]) {
        expect(toQuestion(question(31, { recommended_option }))!.recommendedOption).toBeNull();
    }
});

test("what an AI app did is said as on the web, and opened", () => {
    const did = (meta: Row) =>
        activity("a", { activityType: 6, surfaceType: 10, channelId: null, message: null, meta });
    const task = { displayId: "KSK-1", title: "Order paper", projectId: 4, taskId: 1 };
    const one = did({ app: "Claude", verb: "created", kind: "task", count: 1, items: [task] });
    expect(says(one)).toBe("Claude created task Order paper");
    // It stands out as the name of a person does.
    expect(row(one).sentence).toMatchObject({ before: "", name: "Claude" });
    // Also where a mark for the direction stands in front, as in Arabic.
    const { aiApp } = en.inbox.words;
    const turned = {
        ...en,
        inbox: {
            ...en.inbox,
            words: { ...en.inbox.words, aiApp: { ...aiApp, withApp: `\u200F${aiApp.withApp}` } },
        },
    };
    expect(row(one, turned).sentence).toMatchObject({ before: "\u200F", name: "Claude" });
    expect(says(one, ja)).toBe("Claude がタスク Order paper を作成しました");
    expect(row(one)).toMatchObject({ text: "", target: { app: { screen: "task", id: "1" } } });
    const two = did({
        app: "Claude",
        verb: "status",
        kind: "task",
        count: 2,
        status: "Closed",
        items: [task, { title: "Print" }],
    });
    expect(says(two)).toBe("Claude set 2 tasks to Closed");
    expect(row(two).text).toBe("Order paper, Print");
    const comment = did({
        app: "Claude",
        verb: "commented",
        kind: "comment",
        items: [{ ...task, id: 31 }],
    });
    expect(says(comment)).toBe("Claude commented on Order paper");
    expect(row(comment).target).toEqual({
        app: { screen: "task", id: "1", commentId: "31", projectId: "4" },
    });
    const gone = did({
        app: "Claude",
        verb: "deleted",
        kind: "note",
        url: "/workspace/notes/my/3",
        items: [{ title: "Old" }],
    });
    expect(says(gone)).toBe("Claude deleted note Old");
    expect(row(gone).target).toBeNull();
    // A deleted task keeps its row, so its notice still opens it (MIP-4324).
    const dropped = did({ app: "Claude", verb: "deleted", kind: "task", items: [task] });
    expect(says(dropped)).toBe("Claude deleted task Order paper");
    expect(row(dropped).target).toMatchObject({ app: { screen: "task", id: "1" } });
    expect(says(did({ verb: "revoked", kind: "app", action: "leaked_key" }))).toMatch(
        /^GitHub found/
    );
    expect(says(did({ app: "Claude", verb: "danced", kind: "tango" }))).toBe(
        "Claude made a change"
    );
});

test("anything can be missing", () => {
    for (const broken of [{}, { itemId: "x" }, { itemId: 1, itemBody: 5, itemOptionals: [] }]) {
        const entry = toItem(broken);
        if (entry) expect(() => row({ ...broken, itemId: 1 })).not.toThrow();
    }
    expect(toFeed({ activityType: 3 })).toBeNull();
    expect(says(activity("a", { message: null, meta: null, actor: 5 }))).toContain("Someone");
    expect(toQuestion({ task_id: 1 })).toBeNull();
});

test("a repeat that stopped is worded by the app, which names no plan", () => {
    const stored = item(5, 0, {
        itemBody: {
            title: "A repeating task was paused",
            text: "Your plan does not include repeating tasks.",
        },
        itemOptionals: { kind: "task_repeat", reason: "plan", task_title: "Invoices", task_id: 9 },
    });
    const { text, target } = row(stored);
    expect(says(stored)).toBe("A repeating task was paused");
    expect(text).toBe("“Invoices” is kept. Repeating tasks aren’t available right now.");
    expect(target).toEqual({ app: { screen: "task", id: "9" } });
    expect(row(stored, ja).text).not.toMatch(/プラン/);
    const nameless = { ...stored, itemOptionals: { kind: "task_repeat", reason: "no_tasks" } };
    expect(row(nameless).text).toBe("");
});

test("a task's card that says only the title is not said twice", () => {
    const card = (bodyText: string) =>
        activity("a", {
            activityType: 1,
            message: message({ taskId: 207, body: [], bodyText }),
            meta: { taskClosed: true, displayId: "KSK-207", taskTitle: "Hours" },
        });
    expect(row(card("Hours")).text).toBe("");
    expect(row(card("Hours: done")).text).toBe("Hours: done");
});
