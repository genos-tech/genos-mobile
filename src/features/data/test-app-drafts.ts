/**
 * Drafts that a connected AI app left, for the pictures of the simulator check and for its tests.
 * Like the invented chats, it is never part of a release: `scripts/check-bundle.mjs` proves it.
 * Nothing here unless the check asked for it by name.
 */
import { getLocales } from "expo-localization";
import { Settings } from "react-native";

import type { Api } from "@shared/api";

const text = (value: string) => ({ type: "text", text: value, styles: {} });
const line = (value: string, type = "paragraph") => ({
    type,
    props: {},
    content: [text(value)],
    children: [],
});

const TEXTS = {
    en: {
        short: ["Thursday works for me. I’ll bring the two prints and the paper samples."],
        long: [
            "Here is where the kiosk print stands:",
            "• The first proof was too dark in the lower third.",
            "The second one is right. Ben checked it against the screen this morning.",
            "The printer needs the final file by Wednesday, 17:00.",
            "If anyone still wants to change a word, please say so before noon.",
        ],
        link: ["Everything is in ", "the plan", "."],
        thread: ["Agreed. Let’s take the matte one: it reads better in the sun."],
        table: [
            ["Size", "Price", "Ready"],
            ["A2", "€48", "Tuesday"],
            ["A1", "€72", "Thursday"],
        ],
    },
    ja: {
        short: ["木曜日で大丈夫です。印刷見本を2枚と紙のサンプルを持っていきます。"],
        long: [
            "キオスクの印刷の状況です。",
            "• 最初の校正は下の3分の1が暗すぎました。",
            "2回目は問題ありません。今朝、ベンが画面と見比べて確認しました。",
            "印刷所には水曜日の17時までに最終データが必要です。",
            "文言を直したい方は、正午までに教えてください。",
        ],
        link: ["すべて", "計画", "にまとめてあります。"],
        thread: ["賛成です。マットのほうにしましょう。日なたでも読みやすいです。"],
        table: [
            ["サイズ", "価格", "仕上がり"],
            ["A2", "€48", "火曜日"],
            ["A1", "€72", "木曜日"],
        ],
    },
};

const words = () => TEXTS[getLocales()[0]?.languageCode === "ja" ? "ja" : "en"];

/** A muted thread with three tasks and a note, when the check asks for it. */
export function testThreadApi(): Api | null {
    if (!Settings.get("genosTestThread")) return null;
    const ja = getLocales()[0]?.languageCode === "ja";
    const get = async (path: string) => {
        if (path === "/api/v2/user/notification-preferences/") {
            const target_id = "test-chat-1-last";
            return { muted_targets: [{ target_type: "thread", target_id }] };
        }
        if (path === "/api/v2/task/getTaskByThreadId/") {
            const row = (id: number, displayId: string, title: string, status: string) => ({
                id,
                displayId,
                title,
                status: { status },
            });
            return ja
                ? [
                      row(901, "KSK-231", "キオスクの印刷見本を選ぶ", "WIP"),
                      row(903, "KSK-232", "印刷所に最終データを送る", "Closed"),
                      row(904, "KSK-240", "屋外に置く場合の耐久性を確認する", "Open"),
                  ]
                : [
                      row(901, "KSK-231", "Choose the paper for the kiosk print", "WIP"),
                      row(903, "KSK-232", "Send the final files to the printer", "Closed"),
                      row(904, "KSK-240", "Check how the print holds up outdoors", "Open"),
                  ];
        }
        return [{ noteId: 902, title: ja ? "紙のサンプルの比較" : "Paper samples compared" }];
    };
    return { get, put: async () => ({}), post: async () => null } as unknown as Api;
}

/** "claude", "chatgpt", "other" or "table": what is in the first chats, from the day of the test. */
export function testDraftsApi(): Api | null {
    const setting: unknown = Settings.get("genosTestDrafts");
    if (typeof setting !== "string") return null;
    const t = words();
    const [before = "", label = "", after = ""] = t.link;
    const long = [
        ...t.long.map((one) =>
            one.startsWith("• ") ? line(one.slice(2), "bulletListItem") : line(one)
        ),
        {
            ...line(""),
            content: [
                text(before),
                { type: "link", href: "https://example.com/plan", content: [text(label)] },
                text(after),
            ],
        },
    ];
    const table = {
        type: "table",
        props: {},
        content: {
            type: "tableContent",
            rows: t.table.map((cells) => ({ cells: cells.map((cell) => [text(cell)]) })),
        },
        children: [],
    };
    const draft = (chat: string, thread: string | null, body: unknown[], minutes: number) => ({
        id: `test-draft-${thread ?? chat}`,
        channel_id: chat,
        thread_root_id: thread,
        body,
        body_text: "",
        app: setting === "table" || setting === "long" ? "claude" : setting,
        updated_at: new Date(Date.now() - minutes * 60_000).toISOString(),
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const body =
        setting === "table"
            ? [line(t.long[0]!), table]
            : setting === "long"
              ? long
              : t.short.map((one) => line(one));
    const drafts = [
        draft("test-chat-2", null, body, 12),
        draft(
            "test-chat-1",
            null,
            t.short.map((one) => line(one)),
            25
        ),
        draft(
            "test-chat-2",
            "test-chat-2-2",
            t.thread.map((one) => line(one)),
            40
        ),
    ];
    return {
        get: async (path: string) =>
            path === "/api/v2/runtime-config/" ? { chat_drafts: true } : { drafts },
        delete: async () => undefined,
    } as unknown as Api;
}
