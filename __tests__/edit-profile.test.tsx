import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert } from "react-native";

import { EditProfileScreen } from "@/features/people/edit-profile-screen";
import { StatusScreen } from "@/features/people/status-screen";
import { bytesOf, pickSquare, prepareSquare } from "@/platform/pick";
import { ApiError } from "@shared/api";
import { createProfilePictures } from "@shared/profile-pictures";

import { chooseFrom } from "./helpers/menu";

const mockData: Record<string, unknown> = {};
const mockRouter = { push: jest.fn(), back: jest.fn() };
const mockPick = jest.fn();
jest.mock("@/features/data/data", () => ({
    useDataState: () => ({ status: "ready", data: mockData }),
    retryData: jest.fn(),
}));
jest.mock("@/features/session/session", () => ({
    useSessionState: () => ({
        status: "signed-in",
        account: { userId: "me", name: "Mika Lund", email: "mika@example.test" },
    }),
}));
jest.mock("@/features/emoji/pick", () => ({ pickPlainEmoji: () => mockPick() }));
jest.mock("@/platform/pick", () => ({
    pickSquare: jest.fn(),
    prepareSquare: jest.fn(),
    bytesOf: jest.fn(),
    discard: jest.fn(),
}));
jest.mock(
    "react-native-safe-area-context",
    () => jest.requireActual("react-native-safe-area-context/jest/mock").default
);
jest.mock("expo-router", () => {
    const { Text } = jest.requireActual("react-native");
    const Button = ({
        children,
        accessibilityLabel,
        disabled,
        onPress,
    }: {
        children?: string;
        accessibilityLabel?: string;
        disabled?: boolean;
        onPress: () => void;
    }) => (
        <Text
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel ?? children}
            accessibilityState={{ disabled: !!disabled }}
            onPress={disabled ? undefined : onPress}
        >
            {children}
        </Text>
    );
    return {
        useRouter: () => mockRouter,
        useIsFocused: () => true,
        Stack: {
            Screen: () => null,
            Toolbar: Object.assign(({ children }: { children: unknown }) => children, { Button }),
        },
    };
});

const save = jest.fn(async (_change: object) => {});
const savePicture = jest.fn(async (_file: object) => {});
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));

async function me(more: object = {}) {
    const people = createProfilePictures({
        store: { mark: async () => null, setMark: async () => {} },
        api: {
            get: async () => ({
                data: {
                    members: [
                        {
                            userId: "me",
                            userName: "Mika Lund",
                            role: "Designer",
                            aboutMe: "I draw **signs**",
                            ...more,
                        },
                    ],
                },
            }),
        } as never,
        teamId: "t1",
    });
    await people.refresh();
    mockData.profilePictures = people;
    mockData.myProfile = { save, savePicture };
}

const button = (name: string) => screen.getByRole("button", { name });
let alert: jest.SpyInstance;
beforeEach(() => {
    jest.clearAllMocks();
    alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
});

describe("the status", () => {
    test("a ready one is chosen with one tap, and can be written on", async () => {
        await me();
        await render(<StatusScreen />);
        expect(button("Save")).toBeDisabled();
        expect(screen.queryByText("Clear status")).toBeNull();
        await fireEvent.press(screen.getByLabelText("☕ Coffee Break"));
        expect(screen.getByLabelText("☕ Coffee Break")).toBeSelected();
        const field = screen.getByLabelText("What I’m doing");
        expect(field).toHaveProp("value", "Coffee Break");
        await fireEvent.changeText(field, "Coffee with Ben ");
        expect(screen.getByLabelText("☕ Coffee Break")).not.toBeSelected();
        await fireEvent.press(button("Save"));
        await settle();
        expect(save).toHaveBeenCalledWith({ status: "☕ Coffee with Ben", statusUntil: null });
        expect(mockRouter.back).toHaveBeenCalledTimes(1);
    });

    test("the emoji is another one from the picker", async () => {
        await me({ customStatus: "🌴 On Holiday" });
        await render(<StatusScreen />);
        mockPick.mockResolvedValue("🏔️");
        await fireEvent.press(screen.getByLabelText("Choose an emoji"));
        await settle();
        await fireEvent.press(button("Save"));
        await settle();
        expect(save).toHaveBeenCalledWith({ status: "🏔️ On Holiday", statusUntil: null });
    });

    test("one that is set keeps its end until another is chosen, and can be cleared", async () => {
        const until = Math.ceil(Date.now() / 60_000) * 60_000 + 3_600_000;
        await me({
            customStatus: "🏡 Working from home",
            customStatusExpiry: new Date(until).toISOString(),
        });
        await render(<StatusScreen />);
        expect(screen.getByLabelText("🏡 Working from home")).toBeSelected();
        await fireEvent.changeText(
            screen.getByLabelText("What I’m doing"),
            "Working from home today"
        );
        await fireEvent.press(button("Save"));
        await settle();
        expect(save).toHaveBeenLastCalledWith({
            status: "🏡 Working from home today",
            statusUntil: until,
        });
        await fireEvent.press(screen.getByText("Clear status"));
        await settle();
        expect(save).toHaveBeenLastCalledWith({ status: "", statusUntil: null });
    });

    test("one that is for today says so, not the next day's first minute", async () => {
        await me({
            customStatus: "🏡 Working from home",
            customStatusExpiry: new Date(new Date().setHours(24, 0, 0, 0)).toISOString(),
        });
        await render(<StatusScreen />);
        expect(screen.getByText("Today", { includeHiddenElements: true })).toBeOnTheScreen();
        expect(button("Save")).toBeDisabled();
    });

    test("the end counts from when it is saved, and a time of one's own is picked", async () => {
        await me();
        await render(<StatusScreen />);
        await fireEvent.press(screen.getByLabelText("🚫 Do Not Disturb"));
        await chooseFrom("Clear after", "30 minutes");
        const now = jest.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
        await fireEvent.press(button("Save"));
        now.mockRestore();
        await settle();
        expect(save).toHaveBeenLastCalledWith({
            status: "🚫 Do Not Disturb",
            statusUntil: 1_800_001_800_000,
        });
        await chooseFrom("Clear after", "Pick a date & time…");
        const picker = screen.getAllByLabelText("Clear after").at(-1)!;
        const past = new Date(Date.now() - 60_000);
        await fireEvent(picker, "change", { nativeEvent: { timestamp: +past } }, past);
        await fireEvent.press(button("Save"));
        expect(screen.getByText("Choose a time in the future")).toBeOnTheScreen();
        expect(save).toHaveBeenCalledTimes(1);
    });

    test("an emoji that makes it too long is said before it is sent", async () => {
        await me();
        await render(<StatusScreen />);
        await fireEvent.changeText(screen.getByLabelText("What I’m doing"), "a".repeat(50));
        mockPick.mockResolvedValue("🌴");
        await fireEvent.press(screen.getByLabelText("Choose an emoji"));
        await settle();
        await fireEvent.press(button("Save"));
        expect(screen.getByText("At most 50 characters, with the emoji")).toBeOnTheScreen();
        expect(save).not.toHaveBeenCalled();
    });

    test("one that is over is not offered again", async () => {
        await me({ customStatus: "🏡 WFH", customStatusExpiry: "2020-01-01T00:00:00Z" });
        await render(<StatusScreen />);
        expect(screen.getByLabelText("What I’m doing")).toHaveProp("value", "");
        expect(screen.queryByText("Clear status")).toBeNull();
    });

    test("what was not saved stays, and it says why", async () => {
        await me();
        await render(<StatusScreen />);
        await fireEvent.changeText(screen.getByLabelText("What I’m doing"), "At the dentist");
        save.mockRejectedValueOnce(new ApiError("offline"));
        await fireEvent.press(button("Save"));
        await settle();
        expect(screen.getByText("No connection. Try again when you’re online.")).toBeOnTheScreen();
        expect(screen.getByLabelText("What I’m doing")).toHaveProp("value", "At the dentist");
        expect(mockRouter.back).not.toHaveBeenCalled();
        await fireEvent.press(button("Save"));
        await settle();
        expect(mockRouter.back).toHaveBeenCalledTimes(1);
    });
});

describe("the profile", () => {
    test("only the changed fields are saved", async () => {
        await me();
        await render(<EditProfileScreen />);
        expect(button("Save")).toBeDisabled();
        expect(screen.getByLabelText("About")).toHaveProp("value", "I draw **signs**");
        await fireEvent.changeText(screen.getByLabelText("Job title"), " Lead designer ");
        await fireEvent.changeText(screen.getByLabelText("Name"), "Mika Lund ");
        await fireEvent.press(button("Save"));
        await settle();
        expect(save).toHaveBeenCalledWith({ title: "Lead designer" });
        expect(savePicture).not.toHaveBeenCalled();
        expect(mockRouter.back).toHaveBeenCalledTimes(1);
    });

    test("no name is said before anything is sent, and too long a text cannot be", async () => {
        await me();
        await render(<EditProfileScreen />);
        await fireEvent.changeText(screen.getByLabelText("Name"), "  ");
        await fireEvent.press(button("Save"));
        expect(screen.getByText("Name cannot be empty.")).toBeOnTheScreen();
        expect(save).not.toHaveBeenCalled();
        await fireEvent.changeText(screen.getByLabelText("Name"), "Mika");
        expect(screen.queryByText("Name cannot be empty.")).toBeNull();
        await fireEvent.changeText(screen.getByLabelText("About"), "a".repeat(501));
        expect(screen.getByText("501 / 500")).toBeOnTheScreen();
        expect(button("Save")).toBeDisabled();
    });

    test("a picture is sent once, also when the rest is not saved at first", async () => {
        await me();
        jest.mocked(pickSquare).mockResolvedValue([
            { uri: "file:///whole.jpg", name: "whole.jpg", mime: "image/jpeg" },
        ]);
        jest.mocked(prepareSquare).mockResolvedValue({
            uri: "file:///small.jpg",
            name: "profile.jpg",
            mime: "image/jpeg",
        });
        const bytes = new Uint8Array([1]);
        jest.mocked(bytesOf).mockResolvedValue(bytes);
        await render(<EditProfileScreen />);
        await chooseFrom("Change picture", "Choose a photo");
        await settle();
        expect(pickSquare).toHaveBeenCalledWith("photos");
        expect(screen.getByTestId("new-picture", { includeHiddenElements: true })).toHaveProp(
            "source",
            { uri: "file:///small.jpg" }
        );
        await fireEvent.changeText(screen.getByLabelText("Job title"), "Lead");
        save.mockRejectedValueOnce(new ApiError("server"));
        await fireEvent.press(button("Save"));
        await settle();
        expect(savePicture).toHaveBeenCalledWith(expect.objectContaining({ bytes }));
        expect(screen.getByText("Couldn’t save. Please try again.")).toBeOnTheScreen();
        await fireEvent.press(button("Save"));
        await settle();
        expect(savePicture).toHaveBeenCalledTimes(1);
        expect(save).toHaveBeenCalledTimes(2);
        expect(mockRouter.back).toHaveBeenCalledTimes(1);
    });

    test("what was written is not thrown away without a question", async () => {
        await me();
        await render(<EditProfileScreen />);
        await fireEvent.changeText(screen.getByLabelText("About"), "New");
        await fireEvent.press(button("Close"));
        expect(mockRouter.back).not.toHaveBeenCalled();
        const [title, , buttons] = alert.mock.calls[0];
        expect(title).toBe("Discard your changes?");
        buttons.find((one: { style: string }) => one.style === "destructive").onPress();
        expect(mockRouter.back).toHaveBeenCalledTimes(1);
    });
});
