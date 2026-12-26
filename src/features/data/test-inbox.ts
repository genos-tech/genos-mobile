/**
 * An invented inbox for the pictures of the simulator check. Like the invented chats, it is never
 * part of a release: `scripts/check-bundle.mjs` proves it.
 */
import { getLocales } from "expo-localization";
import { Settings } from "react-native";

import { dateOf } from "@/i18n/time";
import type { InboxStore } from "@shared/inbox";
import {
    type Entry,
    type Feed,
    FeedType,
    type Item,
    ItemType,
    Surface,
} from "@shared/inbox-server";

import { testId } from "./test-names";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const TEXTS = {
    en: {
        question: "Which paper width should the ticket printer use?",
        task: "Order printer paper",
        note: "Demo script",
        mention: ["Ben Okafor", "Can you check the wording before the demo?"],
        comment: "The Lindholm team asked for Danish too.",
        todo: "Call the print shop",
        report: ["Morning report", "2 tasks are late, 3 are due today"],
        reply: "The blue one, please.",
    },
    ja: {
        question: "チケットプリンターの用紙幅はどちらにしますか？",
        task: "用紙の発注",
        note: "デモの台本",
        mention: ["高橋 健一", "デモの前に文面を確認してもらえますか？"],
        comment: "リンドホルムの担当者から、デンマーク語も希望とのことです。",
        todo: "印刷会社に電話する",
        report: ["朝のレポート", "遅れているタスク2件、今日が締切のタスク3件"],
        reply: "青いほうでお願いします。",
    },
};

const item = (id: number, over: Partial<Item>): Item => ({
    kind: "item",
    key: `test-inbox-${id}`,
    at: 0,
    id,
    type: ItemType.notice,
    read: false,
    status: "",
    sender: null,
    body: null,
    optionals: {},
    ...over,
});

/** With picture emoji in the words, for the lines that draw them. */
const coded = (text: string): string =>
    Settings.get("genosTestCodes") === "1" ? `${text} :party: :shape_05:` : text;

const feed = (id: number, name: string, text: string, over: Partial<Feed>): Feed => ({
    kind: "feed",
    key: `test-inbox-${id}`,
    at: 0,
    id: String(id),
    type: FeedType.mention,
    surface: null,
    chatId: "test-chat-2",
    actor: { userId: testId(name), name },
    message: {
        id: `test-inbox-message-${id}`,
        rootId: null,
        taskId: null,
        displayId: "",
        commentId: null,
        body: [],
        text: coded(text),
    },
    meta: {},
    read: false,
    ...over,
});

export async function fillWithTestInbox(
    store: Pick<InboxStore, "putEntries">,
    userId: string
): Promise<void> {
    if (Settings.get("genosTestInbox") === "empty") return;
    const t = TEXTS[getLocales()[0]?.languageCode === "ja" ? "ja" : "en"];
    const now = Date.now();
    // A question that is answered in own words, for the picture with the keyboard open.
    const words = Settings.get("genosTestInbox") === "words";
    const entries: Entry[] = [
        {
            kind: "question",
            key: "test-inbox-1",
            at: now - 5 * MINUTE,
            taskId: "198",
            commentId: 1,
            displayId: "KSK-198",
            title: t.task,
            text: t.question,
            options: words ? [] : ["80 mm", "58 mm"],
            recommendation: words ? "" : "80 mm",
            due: dateOf(now + 3 * DAY),
            askedBy: { userId, name: "Mika Lund" },
            app: "Claude",
        },
        item(2, {
            at: now - 12 * MINUTE,
            type: ItemType.note,
            sender: { userId: "clara", name: "Clara Jensen" },
            optionals: { note_title: t.note, note_type: 1, note_id: 12 },
        }),
        // A merged pull request closed it: no person did.
        feed(8, "", t.task, {
            at: now - 15 * MINUTE,
            type: FeedType.reply,
            surface: Surface.task,
            actor: null,
            message: null,
            meta: {
                taskClosed: true,
                closedByPrMerge: true,
                displayId: "KSK-204",
                taskId: 204,
                firstLineContent: t.task,
            },
        }),
        feed(3, t.mention[0]!, t.mention[1]!, { at: now - 20 * MINUTE }),
        feed(4, "Daniel Reyes", t.comment, {
            at: now - 61 * MINUTE,
            type: FeedType.reply,
            surface: Surface.task,
            message: null,
            meta: {
                displayId: "KSK-207",
                taskId: 207,
                isComment: true,
                firstLineContent: t.comment,
                via: { kind: "oauth", app: "claude" },
            },
        }),
        // What the person's own AI app did.
        feed(9, "", "", {
            at: now - 75 * MINUTE,
            type: FeedType.app,
            surface: Surface.app,
            chatId: null,
            actor: null,
            message: null,
            meta: {
                app: "ChatGPT",
                appFamily: "chatgpt",
                verb: "created",
                kind: "task",
                count: 1,
                url: "/workspace/tasks/project/1/task/207",
                items: [{ kind: "task", id: 207, displayId: "KSK-207", title: t.task }],
            },
        }),
        item(5, {
            at: now - 100 * MINUTE,
            type: ItemType.reminder,
            optionals: { kind: "todo_reminder", preview: t.todo, href: "/workspace/todo" },
        }),
        item(6, {
            at: now - 130 * MINUTE,
            type: ItemType.report,
            read: true,
            body: { title: t.report[0], text: t.report[1] },
        }),
        feed(7, "Aiko Mori", t.reply, { at: now - 3 * DAY, type: FeedType.reply, read: true }),
    ];
    // Without the requests, so that the picture shows the first activities whole.
    const shown =
        Settings.get("genosTestInbox") === "activities"
            ? entries.filter((entry) => entry.kind === "feed")
            : entries;
    await store.putEntries(shown, [], { "inbox.as_of": String(now - 12 * MINUTE) });
}
