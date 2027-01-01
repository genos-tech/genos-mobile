import { render, screen } from "@testing-library/react-native";

import { Avatar } from "@/components/avatar";
import { markedRuns } from "@/components/marked-text";
import { kindName } from "@shared/chat-row";
import { ChatKind } from "@shared/chats";
import { bodyMarks, draftMarks, findMarks } from "@shared/marks";
import { RICH } from "@shared/rich";

jest.mock("@/features/pictures/use-picture", () => ({ usePicture: () => ({ uri: null }) }));
jest.mock("expo-sqlite", () => ({}));

const words = { note: "note", chat: "chat", project: "project" };
const body = [
    {
        type: "paragraph",
        content: [
            { type: "mention", props: { userId: "u1", userName: "Ben" } },
            { type: "text", text: " see " },
            { type: "hashTask", props: { taskId: "5", displayId: "MIP-5", labelMode: "id" } },
        ],
        children: [
            { type: "paragraph", content: [{ type: "hashChat", props: { chatName: "eng" } }] },
        ],
    },
    {
        type: "table",
        content: {
            rows: [{ cells: [[{ type: "mentionGroup", props: { groupName: "design" } }]] }],
        },
    },
];

const marked = (text: string, marks: string[]) =>
    findMarks(text, marks).map((one) => text.slice(one.from, one.to));

test("the marks of a body are what was chosen, also deep in it", () => {
    expect(bodyMarks(body, words)).toEqual(["@Ben", "#MIP-5", "#eng", "@design"]);
    expect(bodyMarks([{ type: "paragraph", content: "@nobody #nothing" }], words)).toEqual([]);
});

test("only a real mention or link is marked", () => {
    expect(marked("@Ben @Benedict me@Ben #MIP-5 #MIP-51 C#", ["@Ben", "#MIP-5"])).toEqual([
        "@Ben",
        "#MIP-5",
    ]);
    // Languages without spaces go straight on.
    expect(marked("@Benさん", ["@Ben"])).toEqual(["@Ben"]);
    expect(marked("@Ben@Ann", ["@Ben", "@Ann"])).toEqual(["@Ben", "@Ann"]);
    expect(marked("@everyone #1", [])).toEqual([]);
});

test("a draft gives the names chosen in it, not the words typed", () => {
    const kept = `${RICH}<p><mention text="@A&amp;B" indicator="@">@A&amp;B</mention> @typed <mention text=":x:" indicator=":">:x:</mention></p>`;
    expect(draftMarks(kept)).toEqual(["@A&B"]);
    expect(draftMarks("@typed")).toEqual([]);
});

test("runs keep their own look, also where a mark crosses them", () => {
    const bold = { fontWeight: "700" as const };
    const runs = markedRuns([{ text: "hi @B" }, { text: "en!", style: bold }], ["@Ben"]);
    expect(runs.map((run) => run.text)).toEqual(["hi ", "@B", "en", "!"]);
    expect(runs[2]!.style).toMatchObject(bold);
    expect(runs[1]!.style).toHaveProperty("color");
    expect(runs[3]!.style).toEqual(bold);
});

test("each kind of chat has its own sign, and a direct chat none", async () => {
    expect(Object.values(ChatKind).map(kindName)).toEqual([
        "direct",
        "group",
        "project",
        "people",
    ]);
    for (const mark of ["group", "project", "people"] as const) {
        const { unmount } = await render(<Avatar name="a" size={48} mark={mark} />);
        expect(
            screen.getByTestId(`chat-mark-${mark}`, { includeHiddenElements: true })
        ).toBeTruthy();
        expect(screen.queryByTestId("online-dot", { includeHiddenElements: true })).toBeNull();
        await unmount();
    }
});

test("a group or project without a photo says its kind once, by its large symbol", async () => {
    for (const kind of ["group", "project"] as const) {
        const { unmount } = await render(<Avatar name="a" size={48} kind={kind} mark={kind} />);
        expect(
            screen.queryByTestId(`chat-mark-${kind}`, { includeHiddenElements: true })
        ).toBeNull();
        await unmount();
    }
    // Several people in a direct chat have the group's large symbol: the sign tells them apart.
    await render(<Avatar name="a" size={48} kind="group" mark="people" />);
    expect(screen.getByTestId("chat-mark-people", { includeHiddenElements: true })).toBeTruthy();
});
