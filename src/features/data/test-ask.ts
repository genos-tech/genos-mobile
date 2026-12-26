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

const TEXTS = {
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
    },
};
type Texts = typeof TEXTS.en;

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
        task(219, t.danish),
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
            { type: "done", session_id: "test" },
        ],
        then: "ends",
    }),
    failed: () => ({ says: [...LOOKED, { type: "error", message: "" }], then: "ends" }),
    lost: (t) => ({
        says: [...LOOKED, sources(t), { type: "answer_delta", text: t.half }],
        then: "breaks",
    }),
    change: () => ({
        says: [
            ...LOOKED,
            {
                type: "tool_call_pending_approval",
                step: 2,
                tool_name: "create_task",
                arguments: {},
                approval_token: "test",
                run_id: "test-ask-run",
            },
        ],
        then: "waits",
    }),
};
PLAYS.stopped = PLAYS.come!;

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
    const t = TEXTS[getLocales()[0]?.languageCode === "ja" ? "ja" : "en"];
    const api = { get: async () => ({}) } as unknown as Server["api"];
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
              ? () => ({
                    reply: Promise.reject(new ApiError("rejected", 429, true, false, true)),
                    read: async () => {},
                    close: () => {},
                })
              : pretend(play || "done", t),
    });
    if (!play) return ask;
    if (live) follow(ask, play);
    ask.write(play === "change" ? t.change : t.question);
    if (play === "typed") return ask;
    ask.send();
    // Once the half answer is there.
    if (play === "stopped") setTimeout(ask.stop, 500);
    return ask;
}
