/**
 * A message, a description and a comment that name everything "@" and "#" can name, for the check
 * with a real finger (`scripts/test-touch.sh`). The pictures do without them.
 */
import { getLocales } from "expo-localization";
import { Settings } from "react-native";

export const namesWanted = () => !!Settings.get("genosTestNames");

const words = (text: string) => ({ type: "text", text, styles: {} });
const line = (...content: unknown[]) => ({ type: "paragraph", content });

const task = {
    type: "hashTask",
    props: { projectId: "1", taskId: "test-task-214", displayId: "KSK-214", title: "Hours" },
};
const note = {
    type: "hashNote",
    props: { noteKind: "my", noteId: "test-note-1", title: "Visitors note" },
};
/** Invented people have their name as their id. A real id has no space, so one has such an id. */
export const testId = (name: string) => (name === "Daniel Reyes" ? "daniel" : name);
const daniel = (userName: string) => ({
    type: "mention",
    props: { userId: "daniel", userName },
});
const design = { type: "mentionGroup", props: { groupId: "7", groupName: "design" } };
const project = { type: "hashProject", props: { projectId: "1", projectName: "Kiosk launch" } };

/**
 * The pictures of the App Store page show a team of one language. The other pictures keep the names
 * and lines in several scripts and the very long names, which are there to try the layout.
 */
const STORE_WORDS: Record<"en" | "ja", Record<string, string>> = {
    en: {
        "佐藤 美咲": "Misaki Sato",
        "印刷テスト、終わりました。紙の幅は80mmで大丈夫です。":
            "The print test is done. 80 mm paper works.",
        "نادية حداد": "Nadia Haddad",
        "شكراً، الملف كامل الآن. أراك يوم 14.":
            "Thanks, the file is complete now. See you on the 14th.",
        "شكراً، سأراجع النص العربي اليوم.": "Thanks, I’ll check the Arabic text today.",
        "了解です。28文字以内で3案つくります。": "Got it. I’ll write three under 28 characters.",
        "明日の朝に共有します。": "I’ll share them tomorrow morning.",
        "Aleksandra Wiśniewska-Kowalczyk": "Aleksandra Nowak",
        "Museum visits 2027: partners and volunteers": "Museum visits 2027",
        "Clara Jensen": "Clara Lind",
        "Opening hours of the new kiosks": "Opening hours text is cut off",
    },
    ja: {
        "نادية حداد": "中村 陽子",
        "شكراً، الملف كامل الآن. أراك يوم 14.": "ファイルはそろいました。14日にお会いしましょう。",
        "Aleksandra Wiśniewska-Kowalczyk": "小林 葵",
        "2027年 美術館訪問の計画（協力館とボランティア）": "2027年 美術館訪問の計画",
        "Ben Okafor": "高橋 健一",
        "Design review": "デザインレビュー",
        "Clara Jensen": "Clara Lind",
        "Opening hours of the new kiosks": "開館時間の文字が途中で切れる",
    },
};

/** Invented data as it is, or, for a picture of the store, with the words of one language. */
export function forStore<T>(value: T): T {
    if (!Settings.get("genosTestStore")) return value;
    const words = STORE_WORDS[getLocales()[0]?.languageCode === "ja" ? "ja" : "en"];
    return JSON.parse(JSON.stringify(value), (_, one) =>
        typeof one === "string" ? (words[one] ?? one) : one
    ) as T;
}

/** One on each line, in the order that the check expects. */
export const NAMES = [task, note, daniel("Daniel Reyes"), design, project].map((name) =>
    line(name)
);

export const NAMES_IN_TASK = [
    line(words("Please ask "), daniel("Daniel Reyes"), words(" about "), project),
];
export const NAMES_IN_COMMENT = [line(words("I asked "), daniel("Daniel"), words(" too."))];
