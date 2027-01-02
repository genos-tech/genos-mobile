/**
 * Messages that ask an AI app, for the pictures of the simulator check. Like the invented chats,
 * they are never part of a release: `scripts/check-bundle.mjs` proves it. Nothing here unless the
 * check asked for it by name.
 */
import { getLocales } from "expo-localization";
import { Settings } from "react-native";

import { AI_APP, AI_APP_ID } from "@shared/ai-asks";
import type { Api } from "@shared/api";
import type { Message } from "@shared/messages";

const WORDS = {
    en: {
        done: "check the opening date against the plan.",
        waiting: "file the follow-up for the print proof.",
        result: "Checked: the plan says the same date. Nothing to change.",
    },
    ja: {
        done: "公開日を計画と照らして確認して",
        waiting: "印刷の校正の続きを起票して",
        result: "確認しました。計画と同じ日付です。変更はありません。",
    },
};

const words = () => WORDS[getLocales()[0]?.languageCode === "ja" ? "ja" : "en"];

/** The two asking messages, the newest of the chat. */
export function testAskMessages(channelId: string, userId: string, now: number): Message[] {
    const mention = { type: "mention", props: { userId: AI_APP_ID, userName: AI_APP.name } };
    return (["done", "waiting"] as const).map((state, index) => {
        const sent = new Date(now - (2 - index) * 60_000).toISOString();
        const text = ` ${words()[state]}`;
        return {
            id: `test-ask-${state}`,
            channelId,
            isThreadReply: false,
            seq: 900 + index,
            sender: { userId, userName: "Mika Lund" },
            body: [
                {
                    type: "paragraph",
                    content: [mention, { type: "text", text, styles: {} }],
                },
            ],
            bodyText: `@${AI_APP.name}${text}`,
            tsSent: sent,
            tsUpdated: sent,
            deletedAt: null,
        };
    });
}

export function testChatAsksApi(): Api | null {
    if (!Settings.get("genosTestChatAsks")) return null;
    const row = (id: number, state: "done" | "waiting") => ({
        ask_id: id,
        message_id: `test-ask-${state}`,
        state,
        ...(state === "done" && {
            seen_app: "claude",
            done_app: "claude",
            done_at: new Date(Date.now() - 30_000).toISOString(),
            result: words().result,
        }),
    });
    return {
        get: async () => ({ supported: true, asks: [row(1, "done"), row(2, "waiting")] }),
        post: async () => ({}),
    } as unknown as Api;
}
