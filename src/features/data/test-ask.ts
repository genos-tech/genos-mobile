/**
 * Invented questions and answers for the pictures of the simulator check. No model is asked: this
 * file plays the server, piece by piece. Only in a build with that check, like `test-chats.ts`.
 */
import { getLocales } from "expo-localization";
import { Settings } from "react-native";

import { openStream } from "@/platform/http";
import { markScreenOpened } from "@/platform/simulator-check";
import { ApiError, createStreams, type OpenStream, type Reply } from "@shared/api";
import type { Ask, AskOptions } from "@shared/ask";

type Server = NonNullable<AskOptions["server"]>;
type Event = Record<string, unknown>;

type Words =
    | "question"
    | "half"
    | "rest"
    | "tickets"
    | "hours"
    | "danish"
    | "chat"
    | "note"
    | "change";
interface Texts extends Record<Words, string> {
    /** The question, how many days ago, and how many questions followed. */
    /** The question before any other change. */
    changeOther: string;
    earlier: [string, number, number][];
    /** A new task, as the server names its parts. */
    task: Record<string, unknown>;
    comment: Record<string, unknown>;
}

const TEXTS: Record<"en" | "ja", Texts> = {
    en: {
        question: "What is still open before the demo on Thursday?",
        half: "Three things are open. The first one is late.\n\n- [Print 200 test tickets](task:203): **blocked**, because the paper has not come.\n- [Opening hours text is cut off](task:214): Mika is on it",
        rest: ", due today.\n- [Danish version of the welcome screen](task:219): due on Friday, after the demo.\n\nClara also asked for access to the demo script [this morning](chat:gm:0b0b0b0b-1111-4222-8333-444455556666), and [the plan for the day](note:personal:4) has no owner yet.",
        tickets: "Print 200 test tickets",
        hours: "Opening hours text is cut off",
        danish: "Danish version of the welcome screen",
        chat: "Kiosk launch",
        note: "Plan for the demo day",
        change: "Make a task for the Danish ticket screen, for me, due Friday",
        changeOther: "Bring the tasks for the demo up to date",
        earlier: [
            ["What is still open before the demo on Thursday?", 0, 2],
            ["Summarize the notes of the visit to the museum", 0, 1],
            ["Who is waiting for me?", 1, 3],
            ["Which tasks did we close this week, and who worked on them?", 1, 1],
            ["Write a short update for the museum’s partners", 9, 2],
            ["What did we decide about the text of the opening hours?", 12, 4],
        ],
        task: {
            title: "Danish version of the ticket screen",
            project_id: "Kiosk launch",
            assignee_id: "Ada Lund",
            due_date: "2027-01-01",
            priority: "High",
            content_text:
                "The words are the same as on the paper ticket.\n\n- Button: **Print ticket**\n- Title: Your visit",
        },
        comment: {
            task_id: "KSK-203",
            body_text: "The paper is late. The print shop says **Wednesday**, before noon.",
        },
    },
    ja: {
        question: "木曜日のデモまでに残っている作業は？",
        half: "3件残っています。1件目は遅れています。\n\n- [テスト用チケット200枚を印刷](task:203)：用紙が届かず、**止まっています**。\n- [開館時間の文字が切れている](task:214)：美香さんが対応中",
        rest: "で、期限は今日です。\n- [ようこそ画面のデンマーク語版](task:219)：期限は金曜日で、デモの後です。\n\n[今朝](chat:gm:0b0b0b0b-1111-4222-8333-444455556666)、Claraさんからデモ台本を見たいという依頼もありました。[当日の計画](note:personal:4)はまだ担当者がいません。",
        tickets: "テスト用チケット200枚を印刷",
        hours: "開館時間の文字が切れている",
        danish: "ようこそ画面のデンマーク語版",
        chat: "キオスク公開準備",
        note: "デモ当日の計画",
        change: "デンマーク語のチケット画面のタスクを金曜期限で私に作って",
        changeOther: "デモのタスクを最新の状態にして",
        earlier: [
            ["木曜日のデモまでに残っている作業は？", 0, 2],
            ["博物館訪問のノートを要約して", 0, 1],
            ["私を待っている人は？", 1, 3],
            ["今週完了したタスクと担当者は？", 1, 1],
            ["博物館のパートナー向けに短い報告を書いて", 9, 2],
            ["開館時間の文言について何を決めた？", 12, 4],
        ],
        task: {
            title: "チケット画面のデンマーク語版",
            project_id: "キオスク公開準備",
            assignee_id: "ルンド 絵里",
            due_date: "2027-01-01",
            priority: "High",
            content_text:
                "文言は紙のチケットと同じです。\n\n- ボタン：**チケットを印刷**\n- タイトル：ご来館について",
        },
        comment: {
            task_id: "KSK-203",
            body_text: "用紙が遅れています。印刷会社によると**水曜日**の午前中に届きます。",
        },
    },
};
/** For the store, the number that the same task has in the list, where a picture shows both. */
const danish = () => (Settings.get("genosTestStore") ? 207 : 219);

const step = (state: "start" | "result", number: number, tool_name: string): Event => ({
    type: `tool_call_${state}`,
    step: number,
    tool_name,
});

const sources = (t: Texts): Event => ({
    type: "sources",
    sources: [
        task(203, t.tickets),
        task(214, t.hours),
        task(danish(), t.danish),
        {
            entity_type: "chat",
            entity_id: "gm:0b0b0b0b-1111-4222-8333-444455556666",
            title: t.chat,
            chat_type: "pm",
            chat_id: "0b0b0b0b-1111-4222-8333-444455556666",
        },
        {
            entity_type: "note",
            entity_id: "note:personal:4",
            title: t.note,
            note_type: "personal",
            note_id: 4,
        },
    ],
});
const task = (id: number, title: string) => ({
    entity_type: "task",
    entity_id: `task:${id}`,
    task_id: id,
    task_display_id: `KSK-${id}`,
    project_id: 1,
    title,
});

const LOOKED = [
    step("start", 1, "search_knowledge_base"),
    step("result", 1, "search_knowledge_base"),
];

/** What the server says, and whether it then says nothing more, ends well, or is gone. */
const PLAYS: Record<string, (t: Texts) => { says: Event[]; then: "waits" | "ends" | "breaks" }> = {
    wait: () => ({ says: [...LOOKED, step("start", 2, "list_tasks")], then: "waits" }),
    come: (t) => ({
        says: [...LOOKED, sources(t), { type: "answer_delta", text: t.half }],
        then: "waits",
    }),
    done: (t) => ({
        says: [
            ...LOOKED,
            sources(t),
            { type: "answer_delta", text: t.half + t.rest },
            { type: "done", session_id: "test", run_id: "test-ask-run" },
        ],
        then: "ends",
    }),
    failed: () => ({ says: [...LOOKED, { type: "error", message: "" }], then: "ends" }),
    lost: (t) => ({
        says: [...LOOKED, sources(t), { type: "answer_delta", text: t.half }],
        then: "breaks",
    }),
    change: (t) => ({
        says: [
            ...LOOKED,
            {
                type: "tool_call_pending_approval",
                step: 2,
                tool_name: "create_task",
                arguments: t.task,
                undoable: true,
                approval_token: "test",
                run_id: "test-ask-run",
            },
        ],
        then: "waits",
    }),
};
PLAYS.stopped = PLAYS.come!;
/** An answer that made a task, which can be taken back. */
PLAYS.undo = (t) => {
    const { says, then } = PLAYS.done!(t);
    const made = {
        ...step("result", 2, "create_task"),
        undo: {
            step_id: 1,
            available_until: "2030-01-01T00:00:00Z",
            task: { task_id: 219, project_id: 1, title: t.task.title },
        },
    };
    return { says: [step("start", 2, "create_task"), made, ...says], then };
};
/** Another change. Genos found the tasks before. */
const instead =
    (tool_name: string, args: (t: Texts) => object, more = {}) =>
    (t: Texts) => {
        const { says, then } = PLAYS.change!(t);
        return {
            says: [
                ...says.slice(0, -1),
                sources(t),
                { ...says.at(-1), tool_name, arguments: args(t), ...more },
            ],
            then,
        };
    };
PLAYS["change-comment"] = instead("add_comment", (t) => t.comment, { undoable: false });
PLAYS["change-update"] = instead("update_task", (t) => ({
    task_id: "KSK-219",
    status: "WIP",
    due_date: "2027-01-08",
    start_date: "2026-12-28",
    current: { start_date: "2026-12-21" },
    body_append: t.comment.body_text,
}));
PLAYS["change-web"] = instead("update_tasks_bulk", () => ({ updates: [] }));

/** The assistant that these pictures need. `limit`: the server does not take the question. */
function pretend(play: string, t: Texts): OpenStream {
    return () => {
        const reply = async (): Promise<Reply> => ({ status: 200, json: async () => ({}) });
        const { says, then } = PLAYS[play]!(t);
        return {
            reply: reply(),
            read(onText) {
                onText(says.map((event) => `${JSON.stringify(event)}\n`).join(""));
                if (then === "ends") return Promise.resolve();
                if (then === "breaks") return Promise.reject(new Error("network"));
                return new Promise(() => {});
            },
            close: () => {},
        };
    };
}

/** A server that turns the question away. */
const refusing =
    (error: ApiError): OpenStream =>
    () => ({
        reply: Promise.reject(error),
        read: async () => {},
        close: () => {},
    });

/** Tells the job once the answer of its own small server is so far as it asked for. */
function follow(ask: Ask, wanted: string) {
    ask.subscribe(() => {
        const turn = ask.get().turns.at(-1);
        if (!turn?.answer) return;
        if (turn.state === "running") {
            // Half of it is there, so it was not held back until the end.
            if (wanted === "live") markScreenOpened("ask-live");
            if (wanted === "live-stop") {
                ask.stop();
                markScreenOpened("ask-live-stop");
            }
        }
        if (wanted === "live-end" && turn.state === "done") markScreenOpened("ask-live-end");
    });
}

/** `make` gives the conversation of the app, with this server instead of a real one. */
export function startTestAsk(make: (server: Server) => Ask): Ask {
    const wanted: unknown = Settings.get("genosTestAsk");
    const play = typeof wanted === "string" ? wanted : "";
    const words = TEXTS[getLocales()[0]?.languageCode === "ja" ? "ja" : "en"];
    // The link in the answer's words has the number of its source.
    const t = { ...words, rest: words.rest.replace("task:219", `task:${danish()}`) };
    const now = Date.now();
    const DAY = 86_400_000;
    const sessions = t.earlier.map(([first_query, days, turn_count], index) => ({
        session_id: `test-ask-${index}`,
        first_query,
        // Not by the hour: at night that would be another day.
        last_active_at: new Date(now - days * DAY - index).toISOString(),
        turn_count,
        is_pinned: index === t.earlier.length - 1,
    }));
    const api = {
        async get(path: string) {
            if (play === "earlier-failed") throw new ApiError("server");
            if (path.endsWith("/skills/")) {
                const skills = [
                    { id: "1", slug: "catch-up", title: "Catch up" },
                    { id: "2", slug: "weekly-review", title: "Weekly review" },
                ];
                return { skills };
            }
            return path.endsWith("/sessions/")
                ? { sessions: play === "earlier-none" ? [] : sessions }
                : {};
        },
    } as unknown as Server["api"];
    const live = play.startsWith("live");
    const ask = make({
        api,
        open: live
            ? createStreams({
                  base: String(Settings.get("genosTestAskServer")),
                  open: openStream,
                  token: async () => "test",
              })
            : play === "limit"
              ? refusing(new ApiError("rejected", 429, true, false, true))
              : play === "consent"
                ? refusing(
                      new ApiError("rejected", 403, true, false, false, "ai_consent_required")
                  )
                : pretend(play || "done", t),
    });
    if (!play || play.startsWith("earlier")) return ask;
    // What is asked from a task, a thread or a message, and what "#" and "/" offer.
    const chatId = "0b0b0b0b-1111-4222-8333-444455556666";
    const scenes: Record<string, () => unknown> = {
        "about-task": () =>
            ask.about({
                kind: "task",
                taskId: 214,
                label: "Agree the new opening hours with the Lindholm team",
            }),
        "about-thread": () => ask.about({ kind: "thread", chatType: 2, chatId, rootId: chatId }),
        "about-message": () =>
            ask.askAbout({ kind: "message", messageId: chatId, label: "Mika Lund 9:05" }),
        name: () => ask.write("#"),
        // A question with a person who was chosen, for the colour of the name in the field.
        named: () => {
            ask.pick({ kind: "user", userId: "Ben Okafor", label: "Ben Okafor" });
            ask.write(`@Ben Okafor ${t.question}`);
        },
        skill: () => ask.write("/"),
    };
    if (scenes[play]) {
        void scenes[play]();
        return ask;
    }
    if (live) follow(ask, play);
    ask.write(
        play === "change" ? t.change : play.startsWith("change") ? t.changeOther : t.question
    );
    if (play === "typed") return ask;
    ask.send();
    // Once the half answer is there.
    if (play === "stopped") setTimeout(ask.stop, 500);
    return ask;
}
