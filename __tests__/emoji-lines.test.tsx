/** Every short line that may hold a picture emoji draws it, and says its name. */
import { render, screen } from "@testing-library/react-native";
import { Text } from "react-native";

import { emojiParts, spokenEmoji } from "@shared/emoji";
import { excerpt, wordsOf } from "@shared/search";
import { EmojiText, useSpokenEmoji } from "@/features/emoji/emoji-text";
import { SentenceText } from "@/features/inbox/sentence-text";

const mockTeam = [{ name: "done2", url: "/media/done2.png", builtIn: true }];
const mockState = { status: "loading" };
jest.mock("@/features/data/data", () => ({ useDataState: () => mockState }));
jest.mock("@/features/emoji/use-emoji", () => ({
    useEmoji: () => ({ team: mockTeam }),
}));
jest.mock("@/features/emoji/glyph", () => {
    const { Text } = jest.requireActual("react-native");
    return {
        EmojiPicture: ({ name, side }: { name: string; side: number }) => (
            <Text testID={`picture-${name}`}>{side}</Text>
        ),
    };
});

const urlOf = (name: string) => (name === "done2" ? "/u" : undefined);

describe("the codes in a line", () => {
    it("splits at the codes of the team's pictures only", () => {
        const picture = { name: "done2", url: "/u" };
        expect(emojiParts("ok :done2:", urlOf)).toEqual(["ok ", picture]);
        expect(emojiParts(":done2::done2:", urlOf)).toEqual([picture, picture]);
        expect(emojiParts("at 10:30:45 :nope:done2: x", urlOf)).toEqual([
            "at 10:30:45 :nope",
            picture,
            " x",
        ]);
        expect(emojiParts("", urlOf)).toEqual([]);
    });

    it("says the name where only text can be", () => {
        expect(spokenEmoji("ok :done2: :nope:", urlOf)).toBe("ok done2 :nope:");
    });
});

it("draws the picture and reads its name", async () => {
    await render(<EmojiText text="Shipped :done2:" />);
    expect(screen.getByTestId("picture-done2")).toBeTruthy();
    expect(screen.getByLabelText("Shipped done2")).toBeTruthy();
    expect(screen.queryByText(/:done2:/)).toBeNull();
});

it("makes the picture as large as the words", async () => {
    await render(<EmojiText variant="footnote" allowFontScaling={false} text=":done2:" />);
    expect(screen.getByTestId("picture-done2")).toHaveTextContent("15");
});

it("leaves a line without a picture as it is", async () => {
    await render(<EmojiText text="10:30 :unknown:" />);
    expect(screen.getByText("10:30 :unknown:")).toBeTruthy();
    expect(screen.queryByTestId("picture-done2")).toBeNull();
});

it("draws the picture in a sentence with a name, such as a reaction", async () => {
    await render(
        <SentenceText
            nameWeight="700"
            sentence={{ before: "", name: "Ben", after: " reacted :done2:", emoji: ":done2:" }}
        />
    );
    expect(screen.getByTestId("picture-done2")).toBeTruthy();
    expect(screen.getByLabelText("Ben reacted done2")).toBeTruthy();
});

it("keeps a code that is part of a name as it is written", async () => {
    await render(
        <SentenceText
            nameWeight="700"
            sentence={{ before: "", name: "Claude Code (plugin:done2:app)", after: " wrote" }}
        />
    );
    expect(screen.queryByTestId("picture-done2")).toBeNull();
    expect(screen.getByText(/plugin:done2:app/)).toBeTruthy();
});

it("gives screen readers' labels the name", async () => {
    function Label() {
        return <Text>{useSpokenEmoji()("a :done2:")}</Text>;
    }
    await render(<Label />);
    expect(screen.getByText("a done2")).toBeTruthy();
});

it("never cuts a code in a found line", () => {
    const parts = excerpt("we are done :done2: now", wordsOf("done"))!;
    expect(parts.filter((part) => part.found).map((part) => part.text)).toEqual([
        "done",
        ":done2:",
    ]);
    const long = `${"a ".repeat(40)}:${"x".repeat(30)}:needle`;
    const cut = excerpt(long, wordsOf("needle"))!.map((part) => part.text);
    expect(cut.join("")).toContain(`:${"x".repeat(30)}:`);
});
