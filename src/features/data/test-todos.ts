/** Invented to-dos for the pictures of the simulator check. Never part of a release. */
import { getLocales } from "expo-localization";
import { Settings } from "react-native";

import { choices } from "@/features/choices/choices";
import { dateOf } from "@/i18n/time";
import { TEST_TAGS } from "@/theme";
import type { Part } from "@shared/choices";
import { GENOS_WEB_HOST } from "@shared/links";
import type { Todo, TodoList } from "@shared/todo-server";
import type { TodoStore } from "@shared/todos";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const TEXTS = {
    en: {
        today: [
            "Send the price list to the [Lindholm Museum](https://example.com/lindholm)",
            "Print 200 test tickets",
            "Buy thicker paper",
            "Ask Priya for the logo",
            "Call the museum about the opening hours",
        ],
        earlier: ["Order printer paper", "Write down how refunds work at the front desk"],
        coming: ["Pack the small kiosk", "Book the train to Lindholm", "Renew the parking permit"],
        done: ["Answer Clara about the keys", "Water the plants"],
        repeat: "Count the cash box",
        from: "From DM",
        tags: ["Sales", "Office", "Home"],
    },
    ja: {
        today: [
            "[リンドホルム美術館](https://example.com/lindholm)に価格表を送る",
            "テスト用チケットを200枚印刷する",
            "厚い紙を買う",
            "Priyaさんにロゴをもらう",
            "開館時間について美術館に電話する",
        ],
        earlier: ["プリンター用紙を注文する", "受付での払い戻しの手順を書いておく"],
        coming: [
            "小型キオスクを梱包する",
            "リンドホルム行きの電車を予約する",
            "駐車許可証を更新する",
        ],
        done: ["鍵の件でClaraさんに返事をする", "植物に水をやる"],
        repeat: "金庫の現金を数える",
        from: "DMから",
        tags: ["営業", "オフィス", "家"],
    },
};

export async function fillWithTestTodos(store: Pick<TodoStore, "setMark">): Promise<void> {
    const t = TEXTS[getLocales()[0]?.languageCode === "ja" ? "ja" : "en"];
    const now = Date.now();
    let ids = 0;
    const todo = (title: string, days: number, over: Partial<Todo> = {}): Todo => ({
        id: String((ids += 1)),
        day: dateOf(now + days * DAY),
        title,
        notes: null,
        done: false,
        doneAt: null,
        parentId: null,
        tagId: null,
        order: 0,
        app: null,
        ...over,
    });
    const notes = [{ type: "paragraph", content: [{ type: "text", text: "A4, 120 g" }] }];
    // As one that was made from a message.
    const href = `https://${GENOS_WEB_HOST}/workspace/chat/dm/test-chat-2/message/2`;
    const source = [
        {
            type: "paragraph",
            content: [
                { type: "text", text: `${t.from}: `, styles: { italic: true } },
                { type: "link", href, content: [{ type: "text", text: href }] },
            ],
        },
    ];
    const items = [
        todo(t.today[0]!, 0, { tagId: 1 }),
        todo(t.today[1]!, 0, { notes: source }),
        todo(t.today[2]!, 0, { parentId: "2" }),
        todo(t.today[3]!, 0, { parentId: "2", done: true, doneAt: now - HOUR }),
        todo(t.today[4]!, 0, { app: "claude" }),
        todo(t.earlier[0]!, -1, { tagId: 2, notes }),
        todo(t.earlier[1]!, -4),
        todo(t.coming[0]!, 1),
        todo(t.coming[1]!, 3, { tagId: 2 }),
        todo(t.coming[2]!, 12, { tagId: 3 }),
        todo(t.done[0]!, 0, { done: true, doneAt: now - 60_000 }),
        todo(t.done[1]!, 0, { done: true, doneAt: now - 120_000, tagId: 3 }),
    ];
    const wanted = Settings.get("genosTestTodos");
    const empty = wanted === "empty";
    // So that what is folded below has room in the picture, or so many for today that the section
    // shows its first few and "Show all".
    const more = [...t.coming, ...t.done].map((title) => todo(title, 0));
    const shown =
        wanted === "few"
            ? [items[0]!, ...items.slice(7)]
            : wanted === "many"
              ? [...items, ...more]
              : items;
    const list: TodoList = {
        repeats: empty
            ? []
            : [
                  {
                      id: 1,
                      title: t.repeat,
                      tagId: 2,
                      rule: "RRULE:FREQ=WEEKLY",
                      start: dateOf(now + 2 * DAY),
                      made: null,
                  },
                  {
                      id: 2,
                      title: t.today[2]!,
                      tagId: null,
                      rule: "RRULE:FREQ=MONTHLY;INTERVAL=2;COUNT=6",
                      start: dateOf(now + 2 * DAY),
                      made: null,
                      paused: true,
                  },
              ],
        items: empty ? [] : shown,
        tags: empty ? [] : t.tags.map((name, at) => ({ id: at + 1, name, color: TEST_TAGS[at]! })),
        reminders: { 1: new Date(now).setHours(23, 0, 0, 0) },
    };
    // The part of the tab that is open: the tasks have the most pictures.
    const part = String(Settings.get("genosTestPart") ?? "mine") as Part;
    choices.set({ part });
    await store.setMark("todos.list", JSON.stringify({ at: now - 12 * 60_000, list }));
}
