/**
 * Invented agent work for the pictures of the simulator check. Like the invented chats, it is never
 * part of a release: `scripts/check-bundle.mjs` proves it. `-genosTestAgents` chooses the case:
 * "intro" (no AI app yet), "empty", "failed", "offline" or "none" (a server without the route).
 */
import { getLocales } from "expo-localization";
import { Settings } from "react-native";

import { dateOf } from "@/i18n/time";
import type { AgentBoardStore } from "@shared/agent-board";
import { type Api, ApiError } from "@shared/api";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const TEXTS = {
    en: {
        project: "Kiosk",
        tasks: [
            "Test the ticket printer",
            "Write the opening hours page",
            "Order printer paper",
            "Translate the kiosk screens into Danish",
            "Check the card reader",
            "Print the demo badges",
            "Update the price list",
            "Send the invite to the demo",
        ],
        comments: [
            "The 80 mm paper prints cleanly. Testing the cutter next.",
            "Draft is ready for you to read.",
            "Waiting for the supplier’s price.",
        ],
        questions: ["Print the badges in color?", "Use the blue logo?"],
        answers: ["Yes", "No, the black one"],
    },
    ja: {
        project: "キオスク",
        tasks: [
            "チケットプリンターの確認",
            "営業時間のページを書く",
            "用紙の発注",
            "キオスク画面をデンマーク語にする",
            "カードリーダーを確認する",
            "デモの名札を印刷する",
            "価格表を更新する",
            "デモの招待を送る",
        ],
        comments: [
            "80mm の用紙はきれいに印字できます。次はカッターを試します。",
            "下書きができました。ご確認ください。",
            "仕入れ先の見積もりを待っています。",
        ],
        questions: ["名札はカラーで印刷しますか？", "青いロゴを使いますか？"],
        answers: ["はい", "いいえ、黒を使います"],
    },
};

const chosen = (): string => String(Settings.get("genosTestAgents") ?? "");

function answers(now: number) {
    const t = TEXTS[getLocales()[0]?.languageCode === "ja" ? "ja" : "en"];
    const ago = (minutes: number) => new Date(now - minutes * MINUTE).toISOString();
    const day = (days: number) => dateOf(now + days * DAY);
    const item = (number: number, over: object) => ({
        task_id: 210 + number,
        display_id: `KSK-${210 + number}`,
        title: t.tasks[number]!,
        project_id: 1,
        project_name: t.project,
        app: "claude",
        at: null,
        due_date: null,
        updates: [],
        ...over,
    });
    const said = (index: number, minutes: number) => ({
        kind: "comment",
        text: t.comments[index]!,
        at: ago(minutes),
        app: "claude",
        name: null,
    });
    const list = (items: object[]) => ({ items, total: items.length });
    const none = chosen() === "intro" || chosen() === "empty";
    const board = {
        connected: chosen() !== "intro",
        today: day(0),
        active: list(
            none
                ? []
                : [
                      item(0, {
                          at: ago(2),
                          updates: [
                              said(0, 2),
                              {
                                  kind: "status",
                                  status: "WIP",
                                  at: ago(14),
                                  app: "claude",
                                  name: null,
                              },
                          ],
                      }),
                      item(1, { app: "chatgpt", at: ago(11), updates: [said(1, 11)] }),
                  ]
        ),
        finished: list(none ? [] : [item(2, { at: ago(95) })]),
        planned: list(
            none
                ? []
                : [3, 4, 5, 6].map((number, index) =>
                      item(number, { due_date: index < 2 ? day(index) : null })
                  )
        ),
        unconfirmed: list(
            none ? [] : [item(7, { at: ago(26 * 60), updates: [said(2, 26 * 60)] })]
        ),
    };
    const answered = none
        ? []
        : t.questions.map((question, index) => ({
              task_id: 198 + index,
              display_id: `KSK-${198 + index}`,
              task_title: t.tasks[2]!,
              project_id: 1,
              comment_id: 90 + index,
              question,
              answer: {
                  choice: t.answers[index],
                  at: ago(45),
                  picked_up: index === 0 ? { app: "claude", at: ago(40) } : null,
              },
          }));
    return { board, questions: { questions: [], answered } };
}

/** Stands for the server. Only the two reads that the view makes are answered. */
export function testAgentsApi(): Api | null {
    if (chosen() === "none") return null;
    const get = async (path: string, query?: Record<string, string | undefined>) => {
        if (chosen() === "failed" && !query?.summary) throw new ApiError("server");
        if (chosen() === "offline") throw new ApiError("offline");
        const { board, questions } = answers(Date.now());
        return path.startsWith("/api/v2/agent/") ? board : questions;
    };
    return { get } as unknown as Api;
}

/** Without a network the device shows what it was told before. */
export async function fillWithTestAgents(store: AgentBoardStore): Promise<void> {
    if (chosen() !== "offline") return;
    const now = Date.now();
    const { board, questions } = answers(now);
    const { createAgentBoard } = await import("@shared/agent-board");
    // Read once with a server, as before the network went.
    await createAgentBoard({
        store,
        api: {
            get: async (path: string) => (path.startsWith("/api/v2/agent/") ? board : questions),
        } as unknown as Api,
        teamId: "test",
        now: () => now - 12 * MINUTE,
    }).refresh();
}
