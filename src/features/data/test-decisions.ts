/** The decisions of the simulator check. */
import { getLocales } from "expo-localization";

import type { Decision, DecisionPage } from "@shared/decisions";

const DAY = 86_400_000;

const TEXTS = {
    en: {
        rows: [
            ["Open the kiosk on 3 March", "The printers arrive the week before."],
            ["Print receipts on 80 mm paper", "The museum already buys that size."],
            ["Weekly review on Fridays", "Most people are in the office then."],
        ],
        person: "Ben Okafor",
        project: "Kiosk launch",
    },
    ja: {
        rows: [
            ["キオスクは3月3日に公開する", "プリンターが前の週に届くため。"],
            ["レシートは80mm紙に印刷する", "美術館がすでにそのサイズを使っているため。"],
            ["週次の振り返りは金曜日", "その日は出社する人が多いため。"],
        ],
        person: "岡田 勉",
        project: "キオスク公開",
    },
};

export async function fillWithTestDecisions(store: {
    putTaskPage(key: string, at: number, value: unknown): Promise<unknown>;
}): Promise<void> {
    const t = TEXTS[getLocales()[0]?.languageCode === "ja" ? "ja" : "en"];
    const now = Date.now();
    const rows = t.rows.map(
        ([title, why], index): Decision => ({
            noteId: `test-note-${index + 1}`,
            kind: "personal",
            title: title!,
            why: why!,
            at: now - (index * 3 + 1) * DAY,
            by: index === 1 ? { app: "claude" } : { name: t.person },
            projectName: t.project,
            replaced: index === 2,
        })
    );
    const page: DecisionPage = { rows, next: null };
    await store.putTaskPage("decisions", now, page);
}
