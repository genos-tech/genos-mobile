/**
 * Invented chats for the pictures of the simulator check. `data.ts` loads this file only in a build
 * with that check, which `app.config.ts` refuses for a release, and `scripts/check-bundle.mjs`
 * proves that a bundle without the check does not contain it.
 */
import { getLocales } from "expo-localization";
import { Settings } from "react-native";

import { COMPARED } from "@/features/chat/field-samples";
import { testQuery } from "@/platform/simulator-check";
import { afterTestPress } from "@/platform/test-press";
import { testAskMessages } from "./test-chat-asks";
import type { Capture } from "@shared/capture";
import { compose } from "@shared/compose";
import { type Chat, ChatKind, type ChatListStore, type Chats } from "@shared/chats";
import type { Inbox } from "@shared/inbox";
import type { Notes } from "@shared/notes";
import type { Tasks } from "@shared/tasks";
import type { Todos } from "@shared/todos";
import type { ChatStore, Message } from "@shared/messages";
import type { Presence } from "@shared/presence";
import type { TeamPerson } from "@shared/profile-pictures";
import type { GroupFinder } from "@shared/find-groups";
import type { Starter } from "@shared/start-chat";
import type { Team } from "@shared/teams";
import type { ViaApp } from "@shared/via-app";

import { forStore, NAMES, namesWanted, testId } from "./test-names";

export { fillWithTestInbox } from "./test-inbox";
export { fillWithTestNotes } from "./test-notes";
export { fillWithTestTasks, testRepeatAsk, testTaskPeople } from "./test-tasks";
export { fillWithTestTodos } from "./test-todos";

const MINUTE = 60_000;

/** Some people have a picture and some have none, so that both are seen. */
const testPicture = (name: string): string | null => {
    const sum = [...name].reduce((total, letter) => total + letter.codePointAt(0)!, 0);
    const file = ["test-person-a", "test-person-b"][sum % 3];
    return file ? `user_profiles/${file}.png` : null;
};

/** What a project's page shows, as it is kept on the device. */
export async function fillWithTestProject(
    store: Pick<ChatStore, "setMark">,
    userId: string
): Promise<void> {
    const ja = testLanguage() === "ja";
    const member = (id: string, name: string, role: string, team = "") => ({
        userId: id,
        name,
        picture: testPicture(name) ?? "",
        role,
        team,
    });
    await store.setMark(
        "project-profile:1",
        JSON.stringify({
            archived: false,
            name: ja ? "キオスク公開準備" : "Kiosk launch",
            code: "KSK",
            isPrivate: true,
            workingDays: [1, 2, 3, 4, 5],
            created: Date.now() - 90 * DAY,
            members: [
                member(userId, "Mika Lund", "owner"),
                member("daniel", "Daniel Reyes", "editor"),
                member(testId("Ben Okafor"), forStore("Ben Okafor"), "editor"),
                member(
                    testId("Clara Lind"),
                    "Clara Lind",
                    "viewer",
                    ja ? "印刷パートナー" : "Print partner"
                ),
            ],
            labels: [
                { id: 1, name: ja ? "ハードウェア" : "Hardware" },
                { id: 2, name: ja ? "文面" : "Copy" },
            ],
        })
    );
}

/** What the pages of chats show: a group, one with 200 people, several people, an archived one. */
export async function fillWithTestChatPages(
    store: Pick<ChatStore, "setMark" | "applyDelta">,
    userId: string
): Promise<void> {
    const ja = testLanguage() === "ja";
    const now = Date.now();
    const me = { userId, name: "Mika Lund" };
    const person = (name: string) => ({ userId: testId(name), name });
    const people = [
        "Clara Lind",
        "Ben Okafor",
        "Daniel Reyes",
        "佐藤 美咲",
        "نادية حداد",
        "Aleksandra Wiśniewska-Kowalczyk",
        "Aiko Mori",
    ].map(person);
    const page = (id: string, kind: number, title: string, members: object[], more = {}) =>
        store.setMark(
            `chat-profile:${id}`,
            JSON.stringify({
                kind,
                title,
                picture: "",
                projectId: null,
                ownerId: "Clara Lind",
                isPrivate: false,
                description: "",
                hostTeam: "",
                external: false,
                archived: false,
                created: now - 90 * DAY,
                partner: null,
                members: (members as { name: string }[]).map((one) => ({
                    picture: testPicture(one.name) ?? "",
                    role: one.name === "Ben Okafor" ? "editor" : "viewer",
                    ...one,
                })),
                ...more,
            })
        );
    await page(
        "test-chat-4",
        ChatKind.group,
        ja ? "デザインレビュー" : "Design review",
        [people[0]!, me, ...people.slice(1)],
        {
            picture: "channel_profiles/test-group.png",
            isPrivate: true,
            description: ja
                ? "毎週木曜日に、画面と印刷物を一緒に見ます。前日までに貼ってください。"
                : "Screens and print, looked at together every Thursday. Post yours the day before.",
        }
    );
    const crowd = Array.from({ length: 193 }, (_, index) => ({
        userId: `guest-${index}`,
        name: ja ? `ボランティア${index + 1}` : `Volunteer ${index + 1}`,
    }));
    await page(
        "test-chat-6",
        ChatKind.group,
        ja
            ? "2027年 美術館訪問の計画（協力館とボランティア）"
            : "Museum visits 2027: partners and volunteers",
        [...people, ...crowd],
        { hostTeam: "Lindholm" }
    );
    // The one that this person owns.
    await page(
        "test-chat-own",
        ChatKind.group,
        ja ? "展示チーム" : "Exhibition team",
        [me, people[1]!, people[0]!],
        {
            ownerId: userId,
            isPrivate: true,
            description: ja ? "秋の展示の準備。" : "Getting the autumn show ready.",
        }
    );
    await page("test-chat-people", ChatKind.people, "", [people[0]!, me, people[1]!]);
    // Of the project whose page says what each may do (`fillWithTestProject`).
    await page(
        "test-chat-2",
        ChatKind.project,
        ja ? "キオスク公開準備" : "Kiosk launch",
        [me, people[2]!, people[1]!, people[0]!],
        { projectId: 1 }
    );
    await page(
        "test-chat-old",
        ChatKind.group,
        ja ? "公開準備 2025" : "Launch 2025",
        [people[0]!, me, people[2]!],
        { archived: true }
    );
    // Of the chat that the pictures show from the inside.
    const pins = TALK[testLanguage()].map(toMessage("test-chat-2", now, userId));
    const pinned = [pins[4], pins[2], pins[0]].flatMap((message, index) =>
        message ? [{ message, by: ["Clara Lind", "Mika Lund", ""][index] }] : []
    );
    for (const id of ["test-chat-2", "test-chat-4"]) {
        const list = id === "test-chat-2" ? pinned : [];
        await store.setMark(`chat-pins:${id}`, JSON.stringify({ list, hidden: 0, limit: 50 }));
    }
    const sent = new Date(now - 80 * DAY).toISOString();
    await store.applyDelta("test-chat-old", "main", {
        server_time: new Date(now).toISOString(),
        retention: { cutoff: null, days: 90, truncated: true },
        data: {
            messages: [
                {
                    id: "test-chat-old-0",
                    channelId: "test-chat-old",
                    seq: 1,
                    isThreadReply: false,
                    sender: { userId: "Clara Lind", userName: "Clara Lind" },
                    body: [
                        line(words(ja ? "皆さん、お疲れさまでした。" : "Thank you, everyone.")),
                    ],
                    tsSent: sent,
                    tsUpdated: sent,
                    deletedAt: null,
                },
            ],
        },
    });
}

/** The team's list of pictures, as it is kept on the device. */
export async function fillWithTestPictures(
    store: Pick<ChatStore, "setMark">,
    userId: string
): Promise<void> {
    const language = testLanguage();
    const names = [
        ...CHATS[language].flatMap(({ kind, name, by }) =>
            kind === ChatKind.direct ? [name, by] : [by]
        ),
        ...TALK[language].map(({ by }) => by),
        "Clara Lind",
    ].filter((name) => name !== "me");
    const ja = language === "ja";
    const person = (userId: string, name: string, picture: string): TeamPerson => ({
        userId,
        name,
        picture,
        title: "",
        team: "",
        about: "",
        status: "",
        statusUntil: null,
        email: "",
        place: "",
        timeZone: "",
        joined: null,
        memberRole: "viewer",
    });
    const others = [...new Set(names)]
        .sort((one, two) => one.localeCompare(two))
        .map((name) => person(testId(name), name, testPicture(name) ?? ""));
    const tonight = new Date().setHours(24, 0, 0, 0);
    const me = {
        ...person(userId, "Mika Lund", ""),
        title: ja ? "プロダクトマネージャー" : "Product Manager",
        about: ja
            ? "**キオスクの立ち上げ**を担当しています。\n\n- 月曜日から木曜日は在宅"
            : "I look after the **kiosk launch**.\n\n- At home from Monday to Thursday",
        status: ja ? "🏡 在宅勤務" : "🏡 Working from home",
        statusUntil: tonight,
        email: "mika@example.com",
        joined: Date.UTC(2024, 8, 2),
        memberRole: "editor" as const,
    };
    const people = [...others, me];
    // The one whose page the pictures show.
    Object.assign(people.find(({ name }) => name === (ja ? "高橋 健一" : "Ben Okafor"))!, {
        title: ja ? "デザイナー" : "Designer",
        about: ja
            ? "**受付とキオスクの画面**を担当しています。急ぎの相談はチャットでどうぞ。\n\n- [デザインの手引き](https://example.com/style)\n- 印刷は火曜日"
            : "**Screens and signs** for the front desk. For anything *urgent*, write in the chat.\n\n- [Our style guide](https://example.com/style)\n- Prints on Tuesdays",
        status: ja ? "🏖️ 金曜日まで休暇" : "🏖️ Away until Friday",
        email: "ben@example.com",
        place: "Africa/Nairobi",
        joined: Date.UTC(2025, 2, 4),
    } satisfies Partial<TeamPerson>);
    await store.setMark("team:people", JSON.stringify(people));
    await store.setMark(
        "team-profile:test-team-1",
        JSON.stringify({
            id: "test-team-1",
            name: "Kiosk Works",
            guest: false,
            picture: "channel_profiles/test-group.png",
            ownerId: "Clara Lind",
            created: Date.UTC(2024, 8, 2),
        } satisfies Team)
    );
    await store.setMark(
        "mention-group:7",
        JSON.stringify(people.slice(0, 5).map((p) => p.userId))
    );
}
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
    /** Marked unread by hand. */
    marked?: boolean;
    /** The AI app the last line was written through. */
    app?: ViaApp;
}

const { direct, group, project, people } = ChatKind;
const day = DAY / MINUTE;

const ALL_CHATS: Record<"en" | "ja", TestChat[]> = {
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
            app: "claude",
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
            marked: true,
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
        // A direct chat of several people.
        {
            name: "Clara Lind, Daniel Reyes",
            kind: people,
            ago: 60,
            by: "Daniel Reyes",
            text: "Lunch at one?",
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
            app: "claude",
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
            marked: true,
        },
        {
            name: "2027年 美術館訪問の計画（協力館とボランティア）",
            kind: group,
            ago: day + 90,
            by: "Daniel Reyes",
            text: "リンドホルムの訪問は木曜日になりました",
        },
        {
            name: "نادية حداد",
            kind: direct,
            ago: 3 * day - 30,
            by: "نادية حداد",
            text: "شكراً، الملف كامل الآن. أراك يوم 14.",
        },
        {
            name: "受付チーム",
            kind: group,
            ago: 3 * day,
            by: "森 愛子",
            text: "では10時に集合しましょう",
        },
        {
            name: "Clara Lind, Daniel Reyes",
            kind: people,
            ago: 60,
            by: "Daniel Reyes",
            text: "1時にお昼はどうですか？",
        },
    ],
};

const CHATS = forStore(ALL_CHATS);

type Talk = {
    /** Who wrote it; "me" for the person themselves. */
    by: string;
    ago: number;
    blocks?: unknown[];
    task?: { title: string; id: string; status: string };
    /** Each emoji with the people who chose it. */
    reactions?: Record<string, string[]>;
    replies?: Talk[];
    /** The AI app it was written through. */
    app?: ViaApp;
};

const words = (text: string, styles = {}) => ({ type: "text", text, styles });
const line = (...content: unknown[]) => ({ type: "paragraph", content });
const mika = { type: "mention", props: { userId: "me", userName: "Mika Lund" } };

const PICTURE = {
    type: "image",
    props: { name: "kiosk-versions.png", url: "/media/test-chat-kiosks.png#size=708x444" },
};
const GENOS_EMOJI = {
    type: "customEmoji",
    props: { name: "genos", url: "/media/test-emoji-genos.png" },
};
/** What the GIF search of the simulator check finds. */
export const testGifs = async () => ({
    gifs: ["Confetti", "Happy face", "Waves"].map((title, index) => ({
        id: `test-gif-${index + 1}`,
        title,
        url: `/media/test-gif-${index + 1}.gif`,
        preview: `/media/test-gif-${index + 1}.gif`,
        width: 200,
        height: 150,
    })),
    next: "",
});
const hours = (name: string) => ({
    type: "file",
    props: { name, url: "/media/test-chat-hours.pdf" },
});

const ALL_TALK: Record<"en" | "ja", Talk[]> = {
    en: [
        {
            by: "Clara Lind",
            ago: day + 40,
            blocks: [
                line(words("Two things are left before "), words("Thursday", { bold: true })),
                { type: "checkListItem", props: { checked: true }, content: "Print the signs" },
                { type: "checkListItem", props: {}, content: "Test the card reader offline" },
            ],
        },
        {
            by: "Clara Lind",
            ago: 45,
            task: { title: "Opening hours text is cut off", id: "KSK-214", status: "WIP" },
        },
        {
            by: "Daniel Reyes",
            ago: 36,
            app: "claude",
            reactions: { "👍": ["Clara Lind", "me"], "🎉": ["Ben Okafor"] },
            replies: [
                {
                    by: "Clara Lind",
                    ago: 32,
                    blocks: [line(words("Then the title needs a shorter version."))],
                },
                {
                    by: "Ben Okafor",
                    ago: 29,
                    blocks: [line(mika, words(" how long can the title be on the small kiosk?"))],
                },
                {
                    by: "me",
                    ago: 25,
                    blocks: [line(words("Up to 28 characters at the largest text size."))],
                },
                {
                    by: "佐藤 美咲",
                    ago: 23,
                    blocks: [line(words("了解です。28文字以内で3案つくります。"))],
                    reactions: { "🙏": ["me", "Clara Lind"] },
                },
                {
                    by: "佐藤 美咲",
                    ago: 22,
                    blocks: [line(words("明日の朝に共有します。"))],
                },
            ],
            blocks: [
                line(
                    words(
                        "I tried it at the front desk with three visitors. Two of them read the " +
                            "hours first and only then looked for the ticket button."
                    )
                ),
                line(words("Notes are here: "), {
                    type: "link",
                    href: "https://example.com/visits",
                    content: [words("example.com/visits")],
                }),
            ],
        },
        { by: "نادية حداد", ago: 28, blocks: [line(words("شكراً، سأراجع النص العربي اليوم."))] },
        { by: "Ben Okafor", ago: 23, blocks: [line(words("The new signs are here."))] },
        { by: "Ben Okafor", ago: 22, blocks: [line(words("They fit the frames."))] },
        {
            by: "Ben Okafor",
            ago: 20,
            blocks: [
                line(mika, words(" can you check the wording before the demo? Two versions:")),
                PICTURE,
                hours("opening-hours.pdf"),
            ],
        },
        {
            by: "me",
            ago: 17,
            app: "chatgpt",
            blocks: [line(words("Looking at it now, on the train. "), GENOS_EMOJI)],
            reactions: { "👍": ["Clara Lind"], ":party:": ["Ben Okafor", "Clara Lind"] },
        },
    ],
    ja: [
        {
            by: "森 愛子",
            ago: day + 40,
            blocks: [
                line(words("木曜日までに残っているのは", { bold: true }), words("2つです")),
                { type: "checkListItem", props: { checked: true }, content: "案内板を印刷する" },
                {
                    type: "checkListItem",
                    props: {},
                    content: "カードリーダーをオフラインで試す",
                },
            ],
        },
        {
            by: "森 愛子",
            ago: 45,
            task: { title: "開館時間の文字が切れている", id: "KSK-214", status: "WIP" },
        },
        {
            by: "Daniel Reyes",
            ago: 36,
            app: "claude",
            reactions: { "👍": ["森 愛子", "me"], "🎉": ["高橋 健一"] },
            replies: [
                {
                    by: "森 愛子",
                    ago: 32,
                    blocks: [line(words("それなら短いタイトルも必要ですね。"))],
                },
                {
                    by: "高橋 健一",
                    ago: 29,
                    blocks: [
                        line(mika, words(" 小さいキオスクではタイトルは何文字まで入りますか？")),
                    ],
                },
                {
                    by: "me",
                    ago: 25,
                    blocks: [line(words("いちばん大きい文字で28文字までです。"))],
                },
                {
                    by: "佐藤 美咲",
                    ago: 23,
                    blocks: [line(words("了解です。28文字以内で3案つくります。"))],
                    reactions: { "🙏": ["me", "森 愛子"] },
                },
            ],
            blocks: [
                line(
                    words(
                        "受付で3人の来館者に試してもらいました。2人は先に開館時間を読み、" +
                            "そのあとでチケットのボタンを探していました。"
                    )
                ),
                line(words("メモはこちらです："), {
                    type: "link",
                    href: "https://example.com/visits",
                    content: [words("example.com/visits")],
                }),
            ],
        },
        { by: "高橋 健一", ago: 23, blocks: [line(words("新しい案内板が届きました。"))] },
        { by: "高橋 健一", ago: 22, blocks: [line(words("枠にも合います。"))] },
        {
            by: "高橋 健一",
            ago: 20,
            blocks: [
                line(mika, words(" デモの前に文面を確認してもらえますか？2つの案があります。")),
                PICTURE,
                hours("開館時間.pdf"),
            ],
        },
        {
            by: "me",
            ago: 17,
            app: "chatgpt",
            blocks: [line(words("いま電車の中で見ています。"), GENOS_EMOJI)],
            reactions: { "👍": ["Clara Lind"], ":party:": ["高橋 健一", "Clara Lind"] },
        },
    ],
};

const TALK = forStore(ALL_TALK);

/** Messages in a row in the last group: a project's chat shows a name on each. */
const GROUP_TALK: Record<"en" | "ja", [by: string, before: number, text: string][]> = {
    en: [
        ["Ben Okafor", 41, "The new badges are here."],
        [
            "Ben Okafor",
            40,
            "One for each of us, and two spare ones for the volunteers on Saturday.",
        ],
        ["Ben Okafor", 38, "They are in the top drawer."],
        ["Clara Lind", 31, "Thank you! Who opens tomorrow?"],
        ["me", 22, "I do."],
        ["me", 21, "I’ll be there at half past nine and switch on the kiosks."],
        ["Aiko Mori", 3, "Then I bring the tickets."],
        ["Aiko Mori", 0, "See you all at ten"],
    ],
    ja: [
        ["高橋 健一", 41, "新しい名札が届きました。"],
        ["高橋 健一", 40, "全員分と、土曜日のボランティアの方のための予備が2枚あります。"],
        ["高橋 健一", 38, "一番上の引き出しに入れてあります。"],
        ["Clara Lind", 31, "ありがとうございます。明日は誰が開けますか？"],
        ["me", 22, "わたしが開けます。"],
        ["me", 21, "9時半に行って、キオスクの電源を入れておきます。"],
        ["森 愛子", 3, "では、わたしはチケットを持っていきます。"],
        ["森 愛子", 0, "では10時に集合しましょう"],
    ],
};

/** Written here and not on the server: refused, or while there is no connection. */
const UNSENT = {
    en: [
        "The second version is easier to read from two meters away.",
        "I’ll send my notes at ten.",
    ],
    ja: ["2つ目の案のほうが、2メートル離れても読みやすいです。", "10時にメモを送ります。"],
};

/** Who can be chosen for a new chat: the people of the invented chats, and one of another team. */
const PEOPLE: Record<"en" | "ja", [name: string, detail: string][]> = {
    en: [
        ["Aiko Mori", "Front desk"],
        ["Ben Okafor", "Developer"],
        ["Clara Lind", "Visitor services"],
        ["Daniel Reyes", "Project lead"],
        ["佐藤 美咲", "Designer"],
        ["نادية حداد", "Curator"],
    ],
    ja: [
        ["森 愛子", "受付"],
        ["高橋 健一", "開発者"],
        ["佐藤 美咲", "デザイナー"],
        ["Clara Lind", "来館者サービス"],
        ["Daniel Reyes", "プロジェクトリーダー"],
        ["Aleksandra Wiśniewska-Kowalczyk", "学芸員"],
    ],
};
const GUEST = { en: ["Eve Morgan", "Lindholm Museum"], ja: ["伊藤 直樹", "リンドホルム美術館"] };

/** Online in the pictures. A person's id here is their name. */
const HERE = forStore(["佐藤 美咲", "Clara Lind", "نادية حداد", "高橋 健一"]);

const testLanguage = () => (getLocales()[0]?.languageCode === "ja" ? "ja" : "en");

export function hearTestPeople(presence: Pick<Presence, "onEvent" | "connected">): void {
    presence.connected(0);
    HERE.forEach((userId) => presence.onEvent("presence.changed", { userId, status: "online" }));
}

export const TEST_GROUPS = [{ id: "1", name: "design", members: 3 }];

export function testStarter(): Starter {
    const language = testLanguage();
    const [guest, team] = GUEST[language];
    return {
        people: async () => [
            ...PEOPLE[language].map(([name, detail]) => ({
                userId: testId(name),
                name,
                detail,
                external: false,
            })),
            { userId: guest!, name: guest!, detail: team!, external: true },
        ],
        direct: async () => "test-chat-1",
        group: async () => "test-chat-2",
    };
}

/** Two open groups, a private one, and a private one that was asked for. */
export function testGroupFinder(): GroupFinder {
    const ja = testLanguage() === "ja";
    const open = { isPrivate: false, picture: "" };
    const closed = { description: "", members: null, isPrivate: true, picture: "" };
    return {
        asked: new Set(["test-group-4"]),
        groups: async () => [
            {
                ...open,
                id: "test-group-1",
                name: ja ? "カフェとショップ" : "Café and shop",
                description: ja ? "" : "Opening hours, stock and the till",
                members: 8,
            },
            // The chat that the job leaves is one to ask for.
            {
                ...closed,
                id:
                    Settings.get("genosTestPress") === "chat-left"
                        ? "test-chat-2"
                        : "test-group-2",
                name: ja ? "予算 2027" : "Budget 2027",
            },
            {
                ...open,
                id: "test-group-3",
                name: ja ? "写真" : "Photography",
                description: ja
                    ? "展示と図録の写真について。撮影の予定もここで決めます。"
                    : "Pictures for the exhibitions and the catalogue, and when we take them",
                members: 23,
            },
            { ...closed, id: "test-group-4", name: ja ? "採用" : "Hiring" },
        ],
        join: async () => {},
        ask: async () => {},
    };
}

/** The chat that is open gets another name and more members, once the job has pressed. */
export function changeTestChat(chats: Pick<Chats, "onEvent">): void {
    if (!Settings.get("genosTestChatChange")) return;
    afterTestPress(() =>
        chats.onEvent("channel.updated", {
            id: "test-chat-2",
            title: "Kiosk launch 2027",
            memberCount: 12,
        })
    );
}

const isOffline = () => !!Settings.get("genosTestOffline");

/** The pictures without a connection. */
export function goTestOffline(
    ...parts: Pick<Chats | Inbox | Notes | Tasks | Todos, "onOffline">[]
): void {
    if (isOffline()) parts.forEach((part) => part.onOffline());
}

const toMessage =
    (channelId: string, now: number, userId: string, root?: string) =>
    (
        { by, ago, blocks, task, reactions = {}, replies = [], app }: Talk,
        index: number
    ): Message => {
        const sent = new Date(now - ago * MINUTE).toISOString();
        const person = (name: string) =>
            name === "me"
                ? { userId, userName: "Mika Lund" }
                : { userId: testId(name), userName: name, avatarImgPath: testPicture(name) };
        const id = `${root ?? channelId}-${index}`;
        return {
            id,
            channelId,
            seq: index + 1,
            isThreadReply: !!root,
            threadRootId: root ?? null,
            replyCount: replies.length,
            sender: person(by),
            ...(app && { metadata: { via: { kind: "oauth", app } } }),
            body: blocks ?? [],
            bodyText: task?.title ?? "",
            ...(task && { taskId: 1, displayId: task.id, taskStatus: task.status }),
            reactions: Object.entries(reactions).flatMap(([emoji, names]) =>
                names.map((name) => ({ id: `${id}-${emoji}-${name}`, emoji, user: person(name) }))
            ),
            tsSent: sent,
            tsUpdated: sent,
            deletedAt: null,
        };
    };

/** Flagged for later: messages of the open chat, one with a reminder, and one of another chat. */
export async function fillWithTestFlags(
    store: Pick<ChatStore, "setMark">,
    userId: string
): Promise<void> {
    const language = testLanguage();
    const now = Date.now();
    const empty = !!Settings.get("genosTestFlags") || Settings.get("genosTestChats") === "empty";
    const ago = (minutes: number) => new Date(now - minutes * MINUTE).toISOString();
    const other = CHATS[language][4]!;
    const elsewhere = toMessage(
        "test-chat-5",
        now,
        userId
    )({ by: other.by, ago: other.ago, blocks: [line(words(other.text))] }, 0);
    const picture = `test-chat-2-${TALK[language].length - 2}`;
    const flags = ["test-chat-2-2", picture, "test-chat-2-2-3", elsewhere.id].map(
        (messageId, index) => ({
            id: `test-chat-flag-${index}`,
            messageId,
            tsCreated: ago(10 + index),
            completedAt: null,
        })
    );
    const tomorrow = new Date(now + DAY).setHours(9, 0, 0, 0);
    const reminder = {
        messageId: "test-chat-2-2",
        remindAt: new Date(tomorrow).toISOString(),
    };
    const mark = (key: string, value: unknown[]) =>
        store.setMark(`flags.${key}`, JSON.stringify(empty ? [] : value));
    await mark("open", flags);
    await mark("reminders", [reminder]);
    await mark("messages", [elsewhere]);
}

/** Something half written in quick capture, or a message that was taken there. */
export function fillWithTestCapture(capture: Capture): Promise<void> {
    const japanese = getLocales()[0]?.languageCode === "ja";
    const text = japanese
        ? "デモの前に文面を確認してもらえますか？2つの案があります。"
        : "Can you check the wording before the demo? Two versions:";
    if (Settings.get("genosTestCapture") === "message") {
        const source = {
            href: "https://example.com/test-chat-2",
            from: "",
        };
        const taken = capture.take({ kind: "todo", text, project: null, source });
        // Opening the app puts away a message that nobody did anything with.
        return taken.then(() => capture.change({ text }));
    }
    if (Settings.get("genosTestCapture") === "similar") {
        return capture.change({
            kind: "task",
            text: japanese ? "開館時間の文字が切れる" : "The opening hours are cut off",
            project: { id: 1, name: japanese ? "キオスク公開準備" : "Kiosk launch" },
        });
    }
    return capture.change({
        text: japanese
            ? "印刷会社に電話して、用紙の納期を確認する"
            : "Call the print shop about the paper for Thursday",
        ...(Settings.get("genosTestCapture") === "task" && {
            kind: "task",
            project: { id: 1, name: japanese ? "キオスク公開準備" : "Kiosk launch" },
        }),
    });
}

/** Emoji of the invented team, built-in ones, and some used of late. */
export async function fillWithTestEmoji(
    store: Pick<ChatStore, "setMark">,
    builtIn: string[]
): Promise<void> {
    const team = ["party", "genos"].map((name) => ({
        name,
        url: `/media/test-emoji-${name}.png`,
        builtIn: false,
    }));
    for (const path of builtIn) {
        const name = path.slice(path.lastIndexOf("/") + 1, -".png".length);
        team.push({ name, url: `/media/${path}`, builtIn: true });
    }
    await store.setMark("emoji.team", JSON.stringify(team));
    await store.setMark("emoji.recent", JSON.stringify(["👍", ":party:", "🙏", "✅", "☕"]));
}

/** Which chats of the list above end with pictures, or say nothing else. */
const CODED: Record<number, { names: string[]; alone?: boolean }> = {
    0: { names: ["party"] },
    1: { names: ["shape_05", "genos"] },
    2: { names: ["shape_12", "party", "shape_03"], alone: true },
    4: { names: ["shape_07"] },
};

const AI_TASKS = {
    en: [
        "Order the badge printer",
        "Write the welcome text",
        "Test the card reader offline",
        "Print the signs for the door",
        "Ask Ben about the cables",
        "Book the room for Friday",
    ],
    ja: [
        "名札プリンターを注文する",
        "歓迎の文章を書く",
        "カードリーダーをオフラインで試す",
        "入口の案内を印刷する",
        "ケーブルについてベンに聞く",
        "金曜日の部屋を予約する",
    ],
};

const aiTasks = (language: "en" | "ja"): Talk[] =>
    AI_TASKS[language].map((title, index) => ({
        by: "me",
        ago: 0,
        app: "claude",
        task: { id: `KSK-${240 + index}`, title, status: index ? "Open" : "WIP" },
    }));

export async function fillWithTestChats(
    store: ChatListStore &
        Pick<ChatStore, "applyDelta" | "save" | "addUnsent" | "failUnsent" | "removeUnsent">,
    userId: string
): Promise<void> {
    const language = getLocales()[0]?.languageCode === "ja" ? "ja" : "en";
    const now = Date.now();
    if (Settings.get("genosTestChats") === "empty") return;
    await store.setMark("chats.as_of", String(now - 12 * MINUTE));
    await store.setMark("chats.pinned", JSON.stringify(["test-chat-4"]));
    await store.setMark("chats.muted", JSON.stringify(["test-chat-6"]));
    // With picture emoji in the last messages, for the lines that draw them.
    const coded = Settings.get("genosTestCodes") === "1" ? CODED : {};
    const rows = CHATS[language].map((chat, index): Chat => {
        const id = `test-chat-${index + 1}`;
        const sent = new Date(now - chat.ago * MINUTE).toISOString();
        const mention = { type: "mention", props: { userId, userName: "Mika Lund" } };
        const { names = [], alone = false } = coded[index] ?? {};
        const text = alone ? "" : chat.text;
        const pictures = names.map((name) => ({
            type: "customEmoji",
            props: {
                name,
                url: name.startsWith("shape_")
                    ? `/media/team_emoji/global/${name}.png`
                    : `/media/test-emoji-${name}.png`,
            },
        }));
        const last: Message = {
            id: `${id}-last`,
            channelId: id,
            isThreadReply: false,
            seq: 1,
            sender:
                chat.by === "me"
                    ? { userId, userName: "Mika Lund" }
                    : { userId: testId(chat.by), userName: chat.by },
            body: [
                ...Array.from({ length: chat.photos ?? 0 }, () => ({ type: "image", props: {} })),
                {
                    type: "paragraph",
                    content: [
                        ...(chat.mention ? [mention] : []),
                        { type: "text", text: (chat.mention ? " " : "") + text, styles: {} },
                        ...(pictures.length ? [words(" "), ...pictures] : []),
                    ],
                },
            ],
            bodyText: [text, ...names.map((name) => `:${name}:`)].join(" ").trim(),
            ...(chat.app && { metadata: { via: { kind: "oauth", app: chat.app } } }),
            tsSent: sent,
            tsUpdated: sent,
            deletedAt: null,
        };
        return {
            id,
            kind: chat.kind,
            title: chat.kind === direct ? "" : chat.name,
            dmPartner:
                chat.kind === direct
                    ? {
                          userId: chat.name,
                          userName: chat.name,
                          avatarImgPath: testPicture(chat.name),
                      }
                    : null,
            // A group and the project have pictures of their own.
            ...(index === 3 && { profileImageUrl: "channel_profiles/test-group.png" }),
            ...(chat.kind === ChatKind.project && {
                projectId: 1,
                profileImageUrl: "project_profiles/test-project.png",
            }),
            unreadCount: chat.unread ?? 0,
            markedUnread: !!chat.marked,
            mentionedAt: chat.mention ? 1 : null,
            memberCount: chat.kind === direct ? null : 8,
            latestMessage: last,
            tsCreated: sent,
        };
    });
    await store.putChats(rows, []);
    // For the search. The chats that the pictures show from the inside have their own.
    const own = ["test-chat-2", "test-chat-3", "test-chat-8"];
    for (const { id, latestMessage } of rows) {
        if (!own.includes(id)) await store.save(latestMessage!);
    }
    const { ago } = CHATS[language][7]!;
    await store.applyDelta("test-chat-8", "main", {
        server_time: new Date(now).toISOString(),
        data: {
            messages: GROUP_TALK[language]
                .map(([by, before, text]) => ({
                    by,
                    ago: ago + before,
                    blocks: [line(words(text))],
                    ...(before === 40 && { reactions: { "🎉": ["Clara Lind", "me"] } }),
                }))
                .map(toMessage("test-chat-8", now, userId)),
        },
    });
    // The chat that the pictures show from the inside.
    const channelId = "test-chat-2";
    // For the pictures that put the message field next to a sent message: a test session cannot
    // send, so the same text is here already, as the newest message.
    const compared =
        Settings.get("genosTestPress") === "formats"
            ? compose(COMPARED[testQuery()] ?? COMPARED.mix!, [], [])
            : null;
    const talk = [
        ...TALK[language],
        ...(namesWanted() ? [{ by: "Clara Lind", ago: 3, blocks: NAMES }] : []),
        ...(compared ? [{ by: "me", ago: 1, blocks: compared.body }] : []),
        // Tasks an AI app made one after another: one card.
        ...(Settings.get("genosTestAiTasks") ? aiTasks(language) : []),
    ];
    await store.applyDelta(channelId, "main", {
        server_time: new Date(now).toISOString(),
        data: {
            messages: [
                ...talk,
                ...(namesWanted() ? [{ by: "Clara Lind", ago: 3, blocks: NAMES }] : []),
            ].map(toMessage(channelId, now, userId)),
        },
    });
    await store.applyDelta(channelId, "threads", {
        server_time: new Date(now).toISOString(),
        data: {
            messages: TALK[language].flatMap(({ replies = [] }, index) =>
                replies.map(toMessage(channelId, now, userId, `${channelId}-${index}`))
            ),
        },
    });
    if (Settings.get("genosTestChatAsks")) {
        await store.applyDelta(channelId, "main", {
            server_time: new Date(now).toISOString(),
            data: { messages: testAskMessages(channelId, userId, now) },
        });
        return;
    }
    const [refused, waiting] = UNSENT[language];
    const write = async (id: string, text: string, ago: number) => {
        // There already when the app is opened again.
        await store.removeUnsent(id);
        await store.addUnsent({
            correlationId: id,
            channelId,
            parentId: null,
            body: [line(words(text))],
            bodyText: text,
            createdAt: now - ago * MINUTE,
            failed: false,
        });
    };
    // They would stand between that message and the field. A picture for the App Store shows a
    // chat in which all is well.
    if (compared || Settings.get("genosTestStore")) return;
    if (isOffline()) return write("test-chat-waiting", waiting!, 1);
    await write("test-chat-refused", refused!, 15);
    await store.failUnsent("test-chat-refused");
}
