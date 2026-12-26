import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { ActionSheetIOS } from "react-native";

import { useDataState } from "@/features/data/data";
import { pickEmoji } from "@/features/emoji/pick";
import { PickerScreen } from "@/features/emoji/picker-screen";
import { WhoScreen } from "@/features/emoji/who-screen";
import { createEmoji } from "@shared/emoji-store";
import type { Message } from "@shared/messages";

const mockRouter = { push: jest.fn(), back: jest.fn() };
const mockSheet = jest.fn();
jest.mock("expo-router", () => {
    const { Text } = jest.requireActual<typeof import("react-native")>("react-native");
    /** The system's button, as a screen reader finds it. */
    const Button = ({
        accessibilityLabel,
        disabled,
        onPress,
    }: {
        accessibilityLabel?: string;
        disabled?: boolean;
        onPress: () => void;
    }) => (
        <Text
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            accessibilityState={{ disabled: !!disabled }}
            onPress={disabled ? undefined : onPress}
        />
    );
    const Toolbar = Object.assign(({ children }: { children: unknown }) => children, { Button });
    return {
        Color: {},
        Stack: {
            Toolbar,
            Screen: ({ options }: { options: object }) => {
                mockSheet(options);
                return null;
            },
        },
        useRouter: () => mockRouter,
        get router() {
            return mockRouter;
        },
    };
});
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));

beforeEach(() => jest.clearAllMocks());

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));

async function ready(message?: Partial<Message>) {
    const marks = new Map<string, string>([
        ["emoji.recent", JSON.stringify(["🙏", "👍🏽"])],
        [
            "emoji.team",
            JSON.stringify([
                { name: "party_time", url: "https://a.example/p.png", builtIn: false },
            ]),
        ],
    ]);
    const emoji = createEmoji({
        store: {
            mark: async (key) => marks.get(key) ?? null,
            setMark: async (key, value) => void marks.set(key, value),
        },
        server: null,
    });
    await emoji.open();
    const changed: (() => void)[] = [];
    let now = message;
    const store = {
        byIds: async () => (now ? [now] : []),
        onChange: (listener: () => void) => {
            changed.push(listener);
            return () => {};
        },
    };
    jest.mocked(useDataState).mockReturnValue({
        status: "ready",
        data: { emoji, store, userId: "me" },
    } as never);
    const change = async (next: Partial<Message>) => {
        now = next;
        await act(async () => changed.forEach((listener) => listener()));
        await settle();
    };
    return { emoji, change };
}

const cell = (name: string) => screen.getByRole("button", { name });
const search = (text: string) => fireEvent.changeText(screen.getByLabelText("Search emoji"), text);

test("the picker starts with those used of late, then the team's, and gives back a choice", async () => {
    const { emoji } = await ready();
    const chosen = pickEmoji();
    await render(<PickerScreen />);
    expect(screen.getByRole("header", { name: "Recently used" })).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Team emoji" })).toBeOnTheScreen();
    expect(cell("party time")).toBeOnTheScreen();
    expect(cell("👍🏽")).toBeOnTheScreen();
    await fireEvent.press(cell("party time"));
    await expect(chosen).resolves.toBe(":party_time:");
    expect(mockRouter.back).toHaveBeenCalled();
    expect(emoji.get().recent[0]).toBe(":party_time:");
});

test("search finds by the English name, and says when there is nothing", async () => {
    await ready();
    await render(<PickerScreen />);
    await search("rocket");
    expect(cell("🚀")).toBeOnTheScreen();
    expect(screen.queryByRole("header", { name: "Team emoji" })).toBeNull();
    await search("party_time");
    expect(cell("party time")).toBeOnTheScreen();
    await search("qqqq");
    expect(screen.getByText("No emoji found")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByRole("header", { name: "Recently used" })).toBeOnTheScreen();
});

test("search finds by a Japanese word too", async () => {
    await ready();
    await render(<PickerScreen />);
    await search("ろけっと");
    expect(cell("🚀")).toBeOnTheScreen();
});

test("a long press offers the other skin colors", async () => {
    await ready();
    const show = jest.spyOn(ActionSheetIOS, "showActionSheetWithOptions").mockImplementation();
    const chosen = pickEmoji();
    await render(<PickerScreen />);
    await search("thumbsup");
    await fireEvent(cell("👍"), "longPress");
    const [{ options }, pick] = show.mock.calls[0]!;
    expect(options).toHaveLength(7);
    await act(async () => pick(3));
    await expect(chosen).resolves.toBe(options[3]);
    show.mockRestore();
});

test("swiping the picker away chooses nothing", async () => {
    await ready();
    const chosen = pickEmoji();
    const view = await render(<PickerScreen />);
    await view.unmount();
    await expect(chosen).resolves.toBeNull();
});

const by = (userId: string, userName: string, emoji: string) => ({
    id: `${userId}-${emoji}`,
    emoji,
    user: { userId, userName },
});

test("who reacted: one emoji first, or everyone with what each gave", async () => {
    const reactions = [
        by("ben", "Ben Okafor", "👍"),
        by("me", "Mika Lund", "👍"),
        by("ben", "Ben Okafor", "🎉"),
        by("clara", "Clara Lind", "🎉"),
    ];
    const { change } = await ready({ id: "m1", reactions } as Partial<Message>);
    await render(<WhoScreen of={{ messageId: "m1" }} emoji="👍" />);
    await settle();
    expect(screen.getByLabelText("Ben Okafor, 👍")).toBeOnTheScreen();
    expect(screen.getByLabelText("Mika Lund (You), 👍")).toBeOnTheScreen();
    expect(screen.queryByText("Clara Lind")).toBeNull();

    await fireEvent.press(screen.getByRole("tab", { name: "All, 4" }));
    expect(screen.getByLabelText("Ben Okafor, 👍, 🎉")).toBeOnTheScreen();
    expect(screen.getByLabelText("Clara Lind, 🎉")).toBeOnTheScreen();

    // Taken back while it is open.
    await fireEvent.press(screen.getByRole("tab", { name: "🎉, 2" }));
    await change({ id: "m1", reactions: reactions.slice(0, 2) } as Partial<Message>);
    expect(screen.getByLabelText("Ben Okafor, 👍")).toBeOnTheScreen();
    await change({ id: "m1", reactions: [] } as Partial<Message>);
    expect(screen.getByText("No reactions any more")).toBeOnTheScreen();
});

test("the sheet of who reacted is as high as its content, up to half the screen", async () => {
    await ready({ id: "m1", reactions: [by("ben", "Ben Okafor", "👍")] } as Partial<Message>);
    await render(<WhoScreen of={{ messageId: "m1" }} />);
    await settle();
    const list = screen.getByLabelText("Ben Okafor, 👍");
    const tall = async (height: number) => {
        await fireEvent(list, "contentSizeChange", 390, height);
        return mockSheet.mock.calls.at(-1)![0].sheetAllowedDetents;
    };
    // The test window is 1334 high, with 34 under it. The bar over the list is 84.
    expect(await tall(306)).toEqual([0.3]);
    expect(await tall(100)).toEqual([0.2]);
    expect(await tall(900)).toEqual([0.5, 1]);
});

// A form sheet sizes its list natively. With anything but one header before it, the list is laid
// over the search field. No render or press shows that, so the shape itself is held here.
test("the sheet holds one header that stays a view, and then the list", async () => {
    await ready();
    const view = await render(<PickerScreen />);
    // Two or more siblings come under a nameless root.
    const { children } = view.toJSON() as unknown as {
        children: { type: string; props: { collapsable?: boolean } }[];
    };
    const [header, list, ...more] = children;
    expect(header?.props.collapsable).toBe(false);
    expect(list?.type).toBe("RCTScrollView");
    expect(more).toEqual([]);
});
