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

import { forStore, testId } from "./test-names";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const TEXTS = {
    en: {
        question: "Which paper width should the ticket printer use?",
        task: "Order printer paper",
        why: "80 mm: it fits the printer at the till",
        note: "Demo script",
        mention: ["Ben Okafor", "Can you check the wording before the demo?"],
        comment: "The Lindholm team asked for Danish too.",
        todo: "Call the print shop",
        report: ["Morning report", "2 tasks are late, 3 are due today"],
        sections: ["Overdue", "Waiting on you"],
        lines: ["Order printer paper", "Test the ticket printer", "Ben asked about the wording"],
        tidy: ["Tidy check", "3 things to decide. Start anywhere; the rest waits."],
        questions: [
            "Nothing has happened for a long time. Still needed?",
            "Their parent is finished. Are these done too?",
            "Same work twice?",
        ],
        stale: ["Draft the returns policy", "No change for 146 days"],
        under: ["Choose the launch music", "Open, inside “Launch week”, which is closed"],
        pair: ["Order printer paper", "Reads like KSK-204 Order paper for the printer"],
        dates: [
            "These dates cannot both be true. Which one moves?",
            "Print the new menu",
            "Due 3 Mar, but it waits for KSK-190 Agree the prices, due 10 Mar",
            "Agree the prices",
        ],
        reply: "The blue one, please.",
        other: "Lindholm Print",
    },
    ja: {
        question: "チケットプリンターの用紙幅はどちらにしますか？",
        task: "用紙の発注",
        why: "80 mm：レジのプリンターに合うためです",
        note: "デモの台本",
        mention: ["高橋 健一", "デモの前に文面を確認してもらえますか？"],
        comment: "リンドホルムの担当者から、デンマーク語も希望とのことです。",
        todo: "印刷会社に電話する",
        report: ["朝のレポート", "遅れているタスク2件、今日が締切のタスク3件"],
        sections: ["期限切れ", "あなた待ち"],
        lines: ["用紙の発注", "チケットプリンターの確認", "高橋さんから文面の質問"],
        tidy: ["整理チェック", "決めることが3件あります。どこからでも始められます。"],
        questions: [
            "長いあいだ動きがありません。まだ必要ですか？",
            "親が完了しています。こちらも完了ですか？",
            "同じ作業が2件？",
        ],
        stale: ["返品ポリシーの下書き", "146日間変更がありません"],
        under: ["ローンチ当日の音楽を選ぶ", "Open。完了した「ローンチ週間」の下にあります"],
        pair: ["用紙の発注", "KSK-204 印刷用紙の注文と内容が似ています"],
        dates: [
            "日付が矛盾しています。どちらを動かしますか？",
            "新しいメニューを印刷する",
            "締切は3月3日ですが、待っている KSK-190 価格を決める の締切は3月10日です",
            "価格を決める",
        ],
        reply: "青いほうでお願いします。",
        other: "リンドホルム印刷",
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

/** A line of the tidy report with its two answers. */
const tidyLine = (
    id: number,
    displayId: string,
    [title, detail]: string[],
    fix: Record<string, unknown>
) => ({
    kind: "task",
    task_id: id,
    display_id: displayId,
    title,
    detail,
    status: "Open",
    link: `/workspace/tasks/project/1/task/${id}`,
    fix: { seen: "0123456789abcdef", ...fix },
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
    // For the picture of a task that an AI app has asked about.
    const asked: Entry[] =
        Settings.get("genosTestTask") === "question"
            ? [
                  {
                      kind: "question",
                      key: "test-inbox-task",
                      at: now - 2 * MINUTE,
                      taskId: "test-task-214",
                      commentId: 1,
                      displayId: "KSK-214",
                      title: t.task,
                      text: t.question,
                      options: ["80 mm", "58 mm"],
                      recommendation: t.why,
                      recommendedOption: "80 mm",
                      due: null,
                      askedBy: { userId, name: "Mika Lund" },
                      app: "Claude",
                  },
              ]
            : [];
    const entries: Entry[] = [
        ...asked,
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
            recommendation: words ? "" : t.why,
            recommendedOption: words ? null : "80 mm",
            due: dateOf(now + 3 * DAY),
            askedBy: { userId, name: "Mika Lund" },
            app: "Claude",
        },
        item(2, {
            at: now - 12 * MINUTE,
            type: ItemType.note,
            sender: { userId: "clara", name: forStore("Clara Jensen") },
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
                taskTitle: t.task,
                taskId: 204,
                firstLineContent: t.task,
            },
        }),
        feed(3, t.mention[0]!, t.mention[1]!, { at: now - 20 * MINUTE }),
        // Read already: held or swiped, it offers "Unread".
        feed(4, "Daniel Reyes", t.comment, {
            at: now - 61 * MINUTE,
            read: true,
            type: FeedType.reply,
            surface: Surface.task,
            message: null,
            meta: {
                displayId: "KSK-207",
                taskTitle: t.task,
                taskId: 207,
                isComment: true,
                firstLineContent: t.comment,
                via: { kind: "oauth", app: "claude" },
            },
        }),
        // A project rule moved it: its owner is the actor, and assigned nothing.
        feed(13, t.mention[0]!, t.lines[1]!, {
            at: now - 40 * MINUTE,
            message: {
                id: "test-inbox-message-13",
                rootId: null,
                taskId: "198",
                displayId: "KSK-198",
                commentId: null,
                body: [],
                text: t.lines[1]!,
            },
            meta: { taskAssign: true, ruleMove: true },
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
        // The tidy report only for its own pictures: the other inbox pictures stay as they are.
        ...(Settings.get("genosTestPath") === "/genos-report/test-inbox-16"
            ? [
                  item(16, {
                      at: now - 125 * MINUTE,
                      type: ItemType.report,
                      read: true,
                      body: {
                          title: t.tidy[0],
                          text: t.tidy[1],
                          sections: [
                              {
                                  heading: t.questions[0]!,
                                  emoji: "💤",
                                  items: [
                                      tidyLine(181, "KSK-181", t.stale, {
                                          code: "still_needed",
                                          to: "Rejected",
                                      }),
                                  ],
                              },
                              {
                                  heading: t.questions[1]!,
                                  emoji: "🚦",
                                  items: [
                                      tidyLine(182, "KSK-182", t.under, {
                                          code: "under_finished",
                                          to: "Closed",
                                          owner: "Ben Okafor",
                                      }),
                                  ],
                              },
                              {
                                  heading: t.dates[0]!,
                                  emoji: "📅",
                                  items: [
                                      tidyLine(183, "KSK-183", [t.dates[1]!, t.dates[2]!], {
                                          code: "due_before_blocker",
                                          moves: [
                                              {
                                                  who: "task",
                                                  task_id: 183,
                                                  display_id: "KSK-183",
                                                  title: t.dates[1],
                                                  field: "due_date",
                                                  to: dateOf(now + 20 * DAY),
                                              },
                                              {
                                                  who: "other",
                                                  task_id: 190,
                                                  display_id: "KSK-190",
                                                  title: t.dates[3],
                                                  field: "due_date",
                                                  to: dateOf(now + 10 * DAY),
                                              },
                                          ],
                                      }),
                                  ],
                              },
                              {
                                  heading: t.questions[2]!,
                                  emoji: "👯",
                                  items: [
                                      {
                                          ...tidyLine(198, "KSK-198", t.pair, {
                                              code: "same",
                                              other_seen: "89abcdef01234567",
                                          }),
                                          other: {
                                              task_id: 204,
                                              display_id: "KSK-204",
                                              title: t.pair[0],
                                          },
                                      },
                                  ],
                              },
                          ],
                      },
                  }),
              ]
            : []),
        item(6, {
            at: now - 130 * MINUTE,
            type: ItemType.report,
            read: true,
            body: {
                title: t.report[0],
                text: t.report[1],
                sections: [
                    {
                        heading: t.sections[0]!,
                        emoji: "🔥",
                        items: [
                            {
                                kind: "task",
                                display_id: "KSK-198",
                                title: t.lines[0]!,
                                status: "WIP",
                                due_date: dateOf(now - 2 * DAY),
                                overdue_days: 2,
                                link: "/workspace/tasks/project/1/task/198",
                            },
                            {
                                kind: "task",
                                display_id: "KSK-207",
                                title: t.lines[1]!,
                                status: "Open",
                                due_date: dateOf(now),
                                link: "/workspace/tasks/project/1/task/207",
                            },
                        ],
                    },
                    {
                        heading: t.sections[1]!,
                        emoji: "🙋",
                        items: [{ text: t.lines[2]! }],
                    },
                ],
            },
        }),
        feed(7, "Aiko Mori", t.reply, { at: now - 3 * DAY, type: FeedType.reply, read: true }),
    ];
    // The requests about the team and about another team, for their own picture.
    if (Settings.get("genosTestInbox") === "requests") {
        const from = { userId: "clara", name: "Clara Jensen" };
        entries.splice(
            0,
            entries.length,
            item(10, {
                at: now - 2 * MINUTE,
                type: ItemType.ownership,
                sender: from,
                status: "pending",
                optionals: {
                    team_name: "Kiosk",
                    deadline: new Date(now + 30 * DAY).toISOString(),
                },
            }),
            item(11, {
                at: now - 3 * MINUTE,
                type: ItemType.connection,
                sender: from,
                status: "pending",
                optionals: { connection_id: "c-1", requesting_team_name: t.other },
            }),
            item(12, {
                at: now - 4 * MINUTE,
                type: ItemType.share,
                sender: from,
                status: "pending",
                optionals: {
                    grant_id: "g-1",
                    object_type: "project",
                    object_name: t.task,
                    owner_team_name: t.other,
                },
            })
        );
    }
    // Without the requests, so that the picture shows the first activities whole.
    const shown =
        Settings.get("genosTestInbox") === "activities"
            ? entries.filter((entry) => entry.kind === "feed")
            : entries;
    await store.putEntries(shown, [], { "inbox.as_of": String(now - 12 * MINUTE) });
}
