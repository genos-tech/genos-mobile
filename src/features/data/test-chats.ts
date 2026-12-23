/**
 * Invented chats for the pictures of the simulator check. `data.ts` loads this file only in a build
 * with that check, which `app.config.ts` refuses for a release, and `scripts/check-bundle.mjs`
 * proves that a bundle without the check does not contain it.
 */
import { getLocales } from "expo-localization";

import { type Chat, ChatKind, type ChatListStore } from "@shared/chats";
import type { Message } from "@shared/messages";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

interface TestChat {
    name: string;
    kind: number;
    /** Minutes ago. */
    ago: number;
    /** Who wrote the last line; "me" for the person themselves. */
    by: string;
    text: string;
    photos?: number;
    unread?: number;
    mention?: boolean;
}

const { direct, group, project } = ChatKind;
const day = DAY / MINUTE;

const CHATS: Record<"en" | "ja", TestChat[]> = {
    en: [
        {
            name: "Ben Okafor",
            kind: direct,
            ago: 3,
            by: "Ben Okafor",
            text: "The card reader works offline now. Want to try it before the demo?",
            unread: 2,
        },
        {
            name: "Kiosk launch",
            kind: project,
            ago: 20,
            by: "Ben Okafor",
            text: "can you check the wording before the demo?",
            unread: 5,
            mention: true,
        },
        {
            name: "Aleksandra Wiśniewska-Kowalczyk",
            kind: direct,
            ago: 46,
            by: "me",
            text: "Thanks, I’ll read it tonight",
        },
        { name: "Design review", kind: group, ago: 89, by: "Clara Lind", text: "", photos: 3 },
        {
            name: "佐藤 美咲",
            kind: direct,
            ago: day,
            by: "佐藤 美咲",
            text: "印刷テスト、終わりました。紙の幅は80mmで大丈夫です。",
        },
        {
            name: "Museum visits 2027: partners and volunteers",
            kind: group,
            ago: day + 90,
            by: "Daniel Reyes",
            text: "The Lindholm visit moved to Thursday",
        },
        {
            name: "نادية حداد",
            kind: direct,
            ago: 3 * day,
            by: "نادية حداد",
            text: "شكراً، الملف كامل الآن. أراك يوم 14.",
        },
        {
            name: "Front desk",
            kind: group,
            ago: 3 * day + 30,
            by: "Aiko Mori",
            text: "See you all at ten",
        },
    ],
    ja: [
        {
            name: "佐藤 美咲",
            kind: direct,
            ago: 3,
            by: "佐藤 美咲",
            text: "カードリーダーがオフラインでも動くようになりました。デモの前に試しますか？",
            unread: 2,
        },
        {
            name: "キオスク公開準備",
            kind: project,
            ago: 20,
            by: "高橋 健一",
            text: "デモの前に文面を確認してもらえますか？",
            unread: 5,
            mention: true,
        },
        {
            name: "Aleksandra Wiśniewska-Kowalczyk",
            kind: direct,
            ago: 46,
            by: "me",
            text: "ありがとうございます。今夜読みます",
        },
        {
            name: "デザインレビュー",
            kind: group,
            ago: 89,
            by: "Clara Lind",
            text: "",
            photos: 3,
        },
        {
            name: "高橋 健一",
            kind: direct,
            ago: day,
            by: "高橋 健一",
            text: "印刷テストが終わりました。用紙の幅は80mmで問題ありません。",
        },
        {
            name: "2027年 美術館訪問の計画（協力館とボランティア）",
            kind: group,
            ago: day + 90,
            by: "Daniel Reyes",
            text: "リンドホルムの訪問は木曜日になりました",
        },
        {
            name: "受付チーム",
            kind: group,
            ago: 3 * day,
            by: "森 愛子",
            text: "では10時に集合しましょう",
        },
    ],
};

export async function fillWithTestChats(store: ChatListStore, userId: string): Promise<void> {
    const language = getLocales()[0]?.languageCode === "ja" ? "ja" : "en";
    const now = Date.now();
    const rows = CHATS[language].map((chat, index): Chat => {
        const id = `test-chat-${index + 1}`;
        const sent = new Date(now - chat.ago * MINUTE).toISOString();
        const mention = { type: "mention", props: { userId, userName: "Mika" } };
        const last: Message = {
            id: `${id}-last`,
            channelId: id,
            isThreadReply: false,
            seq: 1,
            sender:
                chat.by === "me"
                    ? { userId, userName: "Mika" }
                    : { userId: chat.by, userName: chat.by },
            body: [
                ...Array.from({ length: chat.photos ?? 0 }, () => ({ type: "image", props: {} })),
                {
                    type: "paragraph",
                    content: [
                        ...(chat.mention ? [mention] : []),
                        { type: "text", text: (chat.mention ? " " : "") + chat.text, styles: {} },
                    ],
                },
            ],
            bodyText: chat.text,
            tsSent: sent,
            tsUpdated: sent,
            deletedAt: null,
        };
        return {
            id,
            kind: chat.kind,
            title: chat.kind === direct ? "" : chat.name,
            dmPartner: chat.kind === direct ? { userId: chat.name, userName: chat.name } : null,
            unreadCount: chat.unread ?? 0,
            mentionedAt: chat.mention ? 1 : null,
            latestMessage: last,
            tsCreated: sent,
        };
    });
    await store.putChats(rows, []);
}
