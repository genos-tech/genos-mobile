/**
 * Invented tasks for the pictures of the simulator check. Like the invented chats, they are never
 * part of a release: `scripts/check-bundle.mjs` proves it.
 */
import { AI_APP, AI_APP_ID } from "@shared/ai-asks";
import { getLocales } from "expo-localization";
import { Settings } from "react-native";

import { dateOf } from "@/i18n/time";
import type { Person } from "@shared/mentions";
import type { Status, TaskPage, TaskRow, TaskServer } from "@shared/task-server";
import { datesAfter, monthDayOf, type TaskRepeat } from "@shared/task-repeat";
import type { TaskStore } from "@shared/tasks";

import { NAMES_IN_COMMENT, NAMES_IN_TASK, namesWanted, testId } from "./test-names";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const TEXTS = {
    en: {
        projects: ["Kiosk launch", "Museum visits", "Front desk"],
        mine: [
            "Send the price list to the Lindholm Museum",
            "Print 200 test tickets",
            "Opening hours text is cut off",
            "Danish version of the welcome screen",
            "Order printer paper",
            "Train the front desk on refunds",
            "Label the spare keys",
        ],
        milestone: "Demo at Lindholm",
        milestones: ["Ticket printing works offline", "First kiosk in the hall"],
        sprint: "Sprint 26",
        body: "On the small kiosk the last line of the opening hours is hidden under the ticket button. Found by Priya at the front desk.",
        children: [
            "Check it in Danish and Japanese",
            "Shorter title, up to 28 characters",
            "Move the button down by one row",
        ],
        comments: [
            "The hours should stay at the top. Two of three visitors read them first.",
            "Then the button moves. I will send a picture of the small kiosk.",
        ],
        link: "Pictures of the small kiosk",
        file: "opening-hours.pdf",
    },
    ja: {
        projects: ["キオスク公開準備", "美術館訪問", "受付"],
        mine: [
            "リンドホルム美術館に価格表を送る",
            "テスト用チケットを200枚印刷する",
            "開館時間の文字が途中で切れる",
            "ようこそ画面のデンマーク語版",
            "用紙の発注",
            "受付スタッフに払い戻しの手順を説明する",
            "予備の鍵にラベルを貼る",
        ],
        milestone: "リンドホルムでのデモ",
        milestones: ["オフラインでのチケット印刷", "ホールに1台目を設置"],
        sprint: "スプリント26",
        body: "小型キオスクで、開館時間の最後の行がチケットボタンの下に隠れてしまいます。受付でPriyaが見つけました。",
        children: [
            "デンマーク語と日本語で確認する",
            "タイトルを28文字以内に短くする",
            "ボタンを1行下に移動する",
        ],
        comments: [
            "開館時間は一番上に残しましょう。来館者3人中2人が最初に読んでいました。",
            "ではボタンを動かします。小型キオスクの写真を送りますね。",
        ],
        link: "小型キオスクの写真",
        file: "opening-hours.pdf",
    },
};

const language = () => (getLocales()[0]?.languageCode === "ja" ? "ja" : "en");

/** Who a task of the invented projects can be given to. */
export async function testTaskPeople(userId: string): Promise<Person[]> {
    const others =
        language() === "ja"
            ? ["森 愛子", "高橋 健一", "佐藤 美咲", "Clara Lind", "Daniel Reyes"]
            : ["Aiko Mori", "Ben Okafor", "Clara Lind", "Daniel Reyes", "佐藤 美咲"];
    return [
        { userId, name: "Mika Lund" },
        // A person's id here is their name, as in the invented chats.
        ...others.map((name) => ({ userId: testId(name), name })),
    ];
}

/**
 * The repeat in the pictures of the check: "on" or "paused" for a task that repeats, "new" for
 * one that does not yet. Unset: the server does not offer it, and nothing shows.
 */
const repeatShape = (): string => String(Settings.get("genosTestRepeat") ?? "");

function testRepeat(now: number): TaskRepeat | null {
    const shape = repeatShape();
    if (shape !== "on" && shape !== "paused") return null;
    const date = dateOf(now);
    const rule = {
        frequency: "monthly" as const,
        weekdays: [],
        monthDay: monthDayOf(date),
        daysBefore: 3,
    };
    const paused = shape === "paused";
    return {
        ...rule,
        paused,
        date,
        pausedReason: paused ? "too_many_open" : null,
        nextDate: paused ? null : datesAfter(rule, date, 1)[0]!,
        timeZone: "",
        earlierOpen: { count: 1, taskId: "test-task-187" },
    };
}

/** For the pictures, which have no server: what the sheet of a repeat asks. */
export function testRepeatAsk():
    | (<T>(read: (server: TaskServer) => Promise<T>) => Promise<T>)
    | null {
    if (!repeatShape()) return null;
    const server = {
        repeat: async () => ({ repeat: testRepeat(Date.now()), planAllows: true }),
    } as unknown as TaskServer;
    return (read) => read(server);
}

const text = (value: string) => [{ type: "paragraph", content: [{ type: "text", text: value }] }];

export async function fillWithTestTasks(
    store: Pick<TaskStore, "putTaskPage">,
    userId: string
): Promise<void> {
    const t = TEXTS[language()];
    const now = Date.now();
    const at = now - 12 * MINUTE;
    const me = { userId, name: "Mika Lund" };
    const daniel = { userId: "daniel", name: "Daniel Reyes" };
    const row = (
        number: number,
        title: string,
        status: Status,
        days: number | null,
        priority: string | null,
        project: number,
        over: Partial<TaskRow> = {}
    ): TaskRow => ({
        id: `test-task-${number}`,
        displayId: `KSK-${number}`,
        title,
        status,
        customStatus: null,
        priority,
        assignee: me,
        due: days === null ? null : dateOf(now + days * DAY),
        parentId: null,
        projectId: project,
        projectName: t.projects[project - 1]!,
        isMilestone: false,
        milestoneId: null,
        ...over,
    });
    const mine = [
        row(187, t.mine[0]!, "WIP", -2, "High", 2),
        row(203, t.mine[1]!, "Blocked", -1, "Normal", 1),
        row(214, t.mine[2]!, "WIP", 0, "High", 1),
        row(207, t.mine[3]!, "Open", 3, "Normal", 1),
        row(198, t.mine[4]!, "Pending", 3, "Low", 1),
        row(220, t.mine[5]!, "Open", null, null, 3),
        row(221, t.mine[6]!, "Open", null, null, 3),
    ];
    const repeat = testRepeat(now);
    if (repeat) {
        // One that repeats in the lists too, and one that is paused.
        Object.assign(mine[2]!, { repeat });
        Object.assign(mine[4]!, { repeat: { ...repeat, paused: true } });
    }
    const milestone = row(180, t.milestone, "WIP", 9, "High", 1, {
        isMilestone: true,
        milestoneId: 1,
        assignee: daniel,
    });
    /** What the pictures of the task show: which of its tasks are finished, and how long the talk is. */
    const shape = Settings.get("genosTestTask");
    const finished = (index: number) =>
        shape === "all-closed" || (shape !== "none-closed" && index > 0);
    const children = t.children.map((title, index) =>
        row(230 + index, title, finished(index) ? "Closed" : "Open", index ? null : 1, null, 1, {
            parentId: "test-task-214",
            assignee: index ? daniel : me,
        })
    );
    const project = [
        milestone,
        ...mine.filter((one) => one.projectId === 1),
        ...children.slice(0, 1),
    ];
    // Given to somebody of the team who is not in its project.
    if (Settings.get("genosTestOutsider")) {
        const name = language() === "ja" ? "森 愛子" : "Aiko Mori";
        Object.assign(mine[2]!, { assignee: { userId: name, name } });
    }
    const wanted = Settings.get("genosTestTasks");
    const empty = wanted === "empty";
    // So many in one status that the project's page shows its first few and "Show all".
    if (wanted === "many") {
        project.push(
            ...t.mine.slice(0, 6).map((title, index) => row(240 + index, title, "WIP", 2, null, 1))
        );
    }
    await store.putTaskPage("mine", at, empty ? [] : mine);
    await store.putTaskPage(
        "projects",
        at,
        // How much is open in each, and late: the second line under its name.
        t.projects.map((name, index) => ({
            id: index + 1,
            name,
            open: index ? 2 : project.length - 1,
            late: index ? 0 : 1,
        }))
    );
    await store.putTaskPage("project:1", at, {
        name: t.projects[0],
        rows: project,
        statuses: [],
        since: "",
    });
    const mark = { customStatus: null, sprintId: 1 };
    await store.putTaskPage("plan:1", at, {
        milestones: [
            {
                ...mark,
                id: 1,
                taskId: milestone.id,
                title: t.milestone,
                status: "WIP",
                due: dateOf(now + 9 * DAY),
                total: 8,
                closed: 5,
            },
            {
                ...mark,
                id: 2,
                taskId: "test-task-181",
                title: t.milestones[0],
                status: "Open",
                due: dateOf(now - 2 * DAY),
                sprintId: null,
                total: 4,
                closed: 1,
            },
            {
                ...mark,
                id: 3,
                taskId: "test-task-150",
                title: t.milestones[1],
                status: "Closed",
                due: dateOf(now - 20 * DAY),
                sprintId: null,
                total: 6,
                closed: 6,
            },
        ],
        sprints: [
            {
                id: 1,
                name: t.sprint,
                start: dateOf(now - 4 * DAY),
                end: dateOf(now + 9 * DAY),
                archived: false,
            },
        ],
    });
    const page: TaskPage = {
        task: {
            ...mine[2]!,
            effort: "Moderate",
            start: null,
            collaborators: [daniel],
            tags: [
                { name: "bug", color: "mistyrose", textColor: "darkred" },
                { name: "frontend", color: "lightblue", textColor: "darkblue" },
            ],
            assignees: [],
            moreAssignees: 0,
            body: namesWanted() ? NAMES_IN_TASK : text(t.body),
            milestone: { id: milestone.id, displayId: milestone.displayId, title: t.milestone },
            parent: null,
            blockedBy: [],
            links: [{ url: "https://example.com/kiosk", title: t.link }],
            files: [{ url: "/media/test-chat-hours.pdf", name: t.file, kind: "file" }],
            repeat: repeatShape() ? repeat : undefined,
        },
        children,
        done: { closed: children.filter((one) => one.status === "Closed").length, total: 3 },
        comments: Array.from({ length: shape === "long" ? 14 : t.comments.length }, (_, index) => {
            const last = index % t.comments.length;
            return {
                id: index + 1,
                by: last ? me : daniel,
                ...(last === 1 && { app: "claude" as const }),
                body: namesWanted() && last ? NAMES_IN_COMMENT : text(t.comments[last]!),
                at: now - (shape === "long" ? (14 - index) * 30 : last ? 40 : 95) * MINUTE,
                messageId: `test-comment-message-${index + 1}`,
                reactions: index
                    ? []
                    : ["👍", "👀"].map((emoji) => ({
                          id: emoji,
                          emoji,
                          user: { userId: daniel.userId, userName: daniel.name },
                      })),
            };
        }),
        statuses: [],
    };
    if (shape === "asks") Object.assign(page, askTalk(page.comments, me, daniel, now));
    await store.putTaskPage(`task:${mine[2]!.id}`, at, page);
    // The milestone's own page: one works on it, and one helps.
    const own = {
        ...page.task,
        ...milestone,
        milestone: null,
        tags: [],
        links: [],
        files: [],
        assignees: [daniel.name],
        assigneePeople: [daniel],
        collaborators: [me],
    };
    await store.putTaskPage(`task:${milestone.id}`, at, { ...page, task: own, comments: [] });
}

/** Comments that ask an AI app, one in each state, and a teammate's. */
function askTalk(
    comments: TaskPage["comments"],
    me: Person,
    other: Person,
    now: number
): Pick<TaskPage, "comments" | "asks"> {
    const words =
        language() === "ja"
            ? [
                  "エクスポートが遅い理由を調べて",
                  "空のファイルのテストを追加して",
                  "進捗バーの続きを起票して",
                  "リリースノートを下書きして",
              ]
            : [
                  "check why the export is slow.",
                  "add a test for an empty file.",
                  "file the follow-up for the progress bar.",
                  "draft the release note.",
              ];
    const mention = { type: "mention", props: { userId: AI_APP_ID, userName: AI_APP.name } };
    const states = ["done", "seen", "waiting", "waiting"] as const;
    return {
        comments: words.map((line, index) => ({
            ...comments[0]!,
            id: index + 1,
            by: index === 3 ? other : me,
            at: now - (4 - index) * 10 * MINUTE,
            reactions: [],
            body: [{ type: "paragraph", content: [mention, { type: "text", text: ` ${line}` }] }],
        })),
        asks: {
            supported: true,
            asks: states.map((state, index) => ({
                id: index + 1,
                commentId: index + 1,
                askerName: index === 3 ? other.name : me.name,
                mine: index !== 3,
                state,
                seenAt: state === "waiting" ? null : now - 8 * MINUTE,
                seenApp: state === "waiting" ? null : ("claude" as const),
                doneAt: state === "done" ? now - 5 * MINUTE : null,
                doneApp: state === "done" ? ("claude" as const) : null,
            })),
        },
    };
}
