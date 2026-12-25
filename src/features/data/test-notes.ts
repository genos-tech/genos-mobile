/**
 * Invented notes for the pictures of the simulator check. Like the invented chats, they are never
 * part of a release: `scripts/check-bundle.mjs` proves it.
 */
import { getLocales } from "expo-localization";
import { Settings } from "react-native";

import type { Folder, NoteLists, NoteRow, NoteStore } from "@shared/notes";

const HOUR = 60 * 60_000;

const TEXTS = {
    en: {
        folders: ["Kiosk launch", "Museum visits", "Front desk", "Design"],
        mine: [
            "Demo script",
            "Lindholm visit, 15 January",
            "Ideas",
            "Questions for the visit",
            "What we bring",
        ],
        team: ["Screen spec for the small kiosk", "Why visitors leave the ticket line"],
        task: "Decision: the ticket button moves down",
        inTask: "KSK-214 Opening hours text is cut off",
        chat: "Printer test results",
        inChat: "Kiosk launch",
    },
    ja: {
        folders: ["キオスクの公開", "美術館の訪問", "受付", "デザイン"],
        mine: [
            "デモの台本",
            "1月15日 リンドホルム美術館の訪問",
            "アイデア",
            "訪問で聞くこと",
            "持っていくもの",
        ],
        team: ["小型キオスクの画面仕様", "来館者が券売の列を離れる理由"],
        task: "決定: チケットのボタンを下へ動かす",
        inTask: "KSK-214 開館時間の文字が切れている",
        chat: "印刷テストの結果",
        inChat: "キオスクの公開",
    },
};

export async function fillWithTestNotes(store: Pick<NoteStore, "setMark">): Promise<void> {
    const t = TEXTS[getLocales()[0]?.languageCode === "ja" ? "ja" : "en"];
    const now = Date.now();
    const folder = (id: number, section: Folder["section"], parent: number | null = null) => ({
        id,
        section,
        parent,
        name: t.folders[id - 1]!,
    });
    const folders = [
        folder(1, "mine"),
        folder(2, "mine"),
        folder(3, "team"),
        folder(4, "team", 3),
    ];
    const note = (id: number, title: string, hours: number, over: Partial<NoteRow>): NoteRow => ({
        id: `test-note-${id}`,
        kind: "personal",
        section: "mine",
        title,
        folder: null,
        parent: null,
        place: folders.find((one) => one.id === over.folder)?.name ?? "",
        at: now - hours * HOUR,
        ...over,
    });
    const notes = [
        note(1, t.mine[0]!, 0.3, {}),
        note(2, t.mine[1]!, 26, { folder: 2 }),
        note(3, t.mine[2]!, 24 * 9, {}),
        note(4, t.mine[3]!, 28, { folder: 2, parent: "test-note-2" }),
        note(5, t.mine[4]!, 30, { folder: 2, parent: "test-note-2" }),
        note(6, t.team[0]!, 24 * 3, { section: "team", folder: 4 }),
        note(7, t.team[1]!, 24 * 12, { section: "team", folder: 3 }),
        note(8, t.task, 24 * 4, { section: "task", kind: "task", place: t.inTask }),
        note(9, t.chat, 24 * 3.2, { section: "chat", kind: "chat", place: t.inChat }),
    ];
    const recent = [0, 1, 5, 8, 7, 2, 6].map((index) => notes[index]!);
    const value: NoteLists =
        Settings.get("genosTestNotes") === "empty"
            ? { notes: [], folders: [], recent: [] }
            : { notes, folders, recent };
    await store.setMark("notes", JSON.stringify({ at: now - 12 * 60_000, value }));
}
