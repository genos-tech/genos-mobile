/**
 * Report and block switched on, for the pictures of the simulator check and for its tests. Like the
 * invented chats, it is never part of a release: `scripts/check-bundle.mjs` proves it. Nothing here
 * unless the check asked for it by name: without that the app shows what it shows today.
 */
import { getLocales } from "expo-localization";
import { Settings } from "react-native";

import type { Api } from "@shared/api";
import type { InboxStore } from "@shared/inbox";
import { ItemType } from "@shared/inbox-server";
import type { Refusals } from "@shared/refusal";

const HOUR = 60 * 60_000;

const TEXTS = {
    en: {
        request: "A report about a message",
        team: "Juniper Kiosks",
        role: "Technician",
        status: "Installs the kiosks",
        words: "Stop posting these here. Nobody asked you.",
        note: "It is the third one this week.",
    },
    ja: {
        request: "メッセージの通報",
        team: "ジュニパーキオスク",
        role: "技術担当",
        status: "キオスクを設置しています",
        words: "ここにこういうのを投稿するのはやめてください。誰も頼んでいません。",
        note: "今週これで3回目です。",
    },
};

const PEOPLE = ["Ben Okafor", "Clara Lind", "Daniel Reyes", "佐藤 美咲"];

const words = () => TEXTS[getLocales()[0]?.languageCode === "ja" ? "ja" : "en"];

/** The names in the setting, with commas between them. "on": the switch is on, nobody blocked. */
const blockedNames = (setting: string) =>
    setting
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name && name !== "on");

/** Null unless the check asks for report and block: then the server says that it has them. */
export function testSafetyApi(): Api | null {
    const setting: unknown = Settings.get("genosTestSafety");
    if (typeof setting !== "string") return null;
    const t = words();
    const blocked = blockedNames(setting);
    const report = () => ({
        report: {
            id: "test-safety-report",
            reason: "harassment",
            team: { name: t.team },
            goesTo: "team",
            status: "open",
            createdAt: new Date(Date.now() - 2 * HOUR).toISOString(),
            reporter: { name: "Mika Lund" },
            reportedPerson: { name: "Daniel Reyes" },
            canDeleteItem: true,
            note: t.note,
            item: { kind: "message" },
            copy: {
                text: t.words,
                chatId: "test-chat-2",
                sentAt: new Date(Date.now() - 3 * HOUR).toISOString(),
                files: [],
            },
        },
    });
    const get = async (path: string) => {
        if (path === "/api/v2/runtime-config/") {
            return { report_and_block: true, report_reasons_to_support: ["hate", "sexual"] };
        }
        if (path === "/api/v3/blocks/") {
            return {
                blocks: blocked.map((name) => ({
                    person: { id: name, name },
                    blockedAt: new Date(Date.now() - 48 * HOUR).toISOString(),
                })),
            };
        }
        if (path.startsWith("/api/v3/reports/")) return report();
        return {
            data: {
                members: PEOPLE.map((name) => ({
                    userId: name,
                    userName: name,
                    role: t.role,
                    teamName: t.team,
                    customStatus: t.status,
                    tsJoined: "2026-03-02T12:00:00Z",
                })),
            },
        };
    };
    return {
        get,
        post: async () => ({ report: { goesTo: "team" } }),
        delete: async () => undefined,
    } as unknown as Api;
}

/** A report that waits for this person's answer, first among the requests. */
export async function fillWithTestReport(store: Pick<InboxStore, "putEntries">): Promise<void> {
    if (typeof Settings.get("genosTestSafety") !== "string") return;
    const now = Date.now();
    await store.putEntries(
        [
            {
                kind: "item",
                key: "test-safety-inbox",
                at: now - 2 * 60_000,
                id: 900,
                type: ItemType.contentReport,
                read: false,
                status: "pending",
                sender: null,
                body: { title: words().request },
                optionals: { kind: "content_report", report_id: "test-safety-report" },
            },
        ],
        [],
        {}
    );
}

/** The team's filter refused what was typed into the open chat. */
export function fillWithTestRefusal(refusals: Refusals): void {
    if (Settings.get("genosTestRefused")) {
        refusals.set("test-chat-2", { kind: "word", found: "stupid" });
    }
}
