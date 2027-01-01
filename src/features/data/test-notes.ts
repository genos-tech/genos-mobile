/**
 * Invented notes for the pictures of the simulator check. Like the invented chats, they are never
 * part of a release: `scripts/check-bundle.mjs` proves it.
 */
import { getLocales } from "expo-localization";
import { Settings } from "react-native";

import { type NoteCopyStore, noteCopyKey } from "@shared/kept-notes";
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
        projects: ["Kiosk", "Gift shop"],
        milestones: ["Pilot at the north entrance", "First prototype"],
        taskNotes: ["Test plan for the pilot", "What the prototype taught us", "Price labels"],
        inShop: "GFT-31 Labels for the shelves",
        inTask: "KSK-214 Opening hours text is cut off",
        chat: "Printer test results",
        inChat: "Kiosk launch",
        script: {
            goal: "Goal",
            aim: "Show in five minutes that a visitor gets a ticket without help.",
            before: "Before the visit",
            done: "Print two test tickets",
            open: "Charge the small kiosk",
            steps: ["Start on the welcome screen", "Buy one adult ticket", "Change the language"],
            ask: "Ask how many visitors come on a Saturday.",
        },
        page: "HTML page: Ticket line, before and after",
        inPage: "Waiting time went from six minutes to two at the pilot entrance.",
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
        projects: ["キオスク", "ミュージアムショップ"],
        milestones: ["北口での試験導入", "最初の試作"],
        taskNotes: ["試験導入のテスト計画", "試作でわかったこと", "値札"],
        inShop: "GFT-31 棚の表示",
        inTask: "KSK-214 開館時間の文字が切れている",
        chat: "印刷テストの結果",
        inChat: "キオスクの公開",
        script: {
            goal: "目的",
            aim: "来館者が手助けなしでチケットを買えることを、5分で見せる。",
            before: "訪問の前に",
            done: "テストのチケットを2枚印刷する",
            open: "小型キオスクを充電する",
            steps: ["最初の画面から始める", "大人のチケットを1枚買う", "言語を切り替える"],
            ask: "土曜日の来館者数を聞く。",
        },
        page: "HTML page: 券売の列の前と後",
        inPage: "試験導入の入口では、待ち時間が6分から2分になった。",
    },
};

/** The blocks of two notes, as the editor of the web app writes them. */
function testCopies(t: (typeof TEXTS)["en"]) {
    const block = (type: string, text: string, props: object = {}) => ({
        type,
        props,
        content: [{ type: "text", text, styles: {} }],
    });
    const { script } = t;
    return [
        {
            title: t.mine[0]!,
            html: false,
            body: [
                block("heading", script.goal, { level: 2 }),
                block("paragraph", script.aim),
                block("heading", script.before, { level: 3 }),
                block("checkListItem", script.done, { checked: true }),
                block("checkListItem", script.open, { checked: false }),
                ...script.steps.map((step) => block("numberedListItem", step)),
                block("quote", script.ask),
            ],
        },
        {
            title: t.mine[1]!,
            html: true,
            body: [
                {
                    type: "paragraph",
                    content: [{ type: "text", text: t.page, styles: { bold: true } }],
                },
                block("paragraph", t.inPage),
            ],
        },
    ];
}

export async function fillWithTestNotes(
    store: Pick<NoteStore, "setMark"> & Pick<NoteCopyStore, "putTaskPage">
): Promise<void> {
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
    const taskNote = (
        id: number,
        title: string,
        hours: number,
        place: string,
        project: number,
        milestone?: number
    ) =>
        note(id, title, hours, {
            section: "task",
            kind: "task",
            place,
            project,
            ...(milestone && { milestone }),
        });
    const notes = [
        note(1, t.mine[0]!, 0.3, {}),
        note(2, t.mine[1]!, 26, { folder: 2 }),
        note(3, t.mine[2]!, 24 * 9, {}),
        note(4, t.mine[3]!, 28, { folder: 2, parent: "test-note-2" }),
        note(5, t.mine[4]!, 30, { folder: 2, parent: "test-note-2" }),
        note(6, t.team[0]!, 24 * 3, { section: "team", folder: 4 }),
        note(7, t.team[1]!, 24 * 12, { section: "team", folder: 3 }),
        taskNote(8, t.task, 24 * 4, t.inTask, 1),
        note(9, t.chat, 24 * 3.2, {
            section: "chat",
            kind: "chat",
            place: t.inChat,
            link: { chatId: "test-chat-1", chatType: "gm" },
        }),
        taskNote(10, t.taskNotes[0]!, 24 * 5, t.inTask, 1, 180),
        taskNote(11, t.taskNotes[1]!, 24 * 40, t.inTask, 1, 150),
        taskNote(12, t.taskNotes[2]!, 24 * 6, t.inShop, 2),
    ];
    const recent = [0, 1, 5, 8, 7, 2, 6].map((index) => notes[index]!);
    const value: NoteLists =
        Settings.get("genosTestNotes") === "empty"
            ? { notes: [], folders: [], recent: [] }
            : {
                  notes,
                  folders,
                  recent,
                  projects: t.projects.map((name, index) => ({ id: index + 1, name })),
                  milestones: [
                      { id: 180, title: t.milestones[0]!, closed: false },
                      { id: 150, title: t.milestones[1]!, closed: true },
                  ],
              };
    await store.setMark("notes", JSON.stringify({ at: now - 12 * 60_000, value }));
    for (const [index, copy] of testCopies(t).entries()) {
        const key = noteCopyKey("personal", `test-note-${index + 1}`);
        await store.putTaskPage(key, now, { ...copy, at: now });
    }
}
