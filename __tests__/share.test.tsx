/** What another app shared: the sheet that asks where to, and what gets there. */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert, AppState } from "react-native";

import { redirectSystemPath } from "@/app/+native-intent";
import { useDataState } from "@/features/data/data";
import { session } from "@/features/session/session";
import { hasShared, setTestShare } from "@/features/share/share";
import { ShareHost } from "@/features/share/share-host";
import { ShareScreen } from "@/features/share/share-screen";
import * as pick from "@/platform/pick";
import { clearShared, type SharedIn, takeShared } from "@/platform/shared-in";
import type { Chat } from "@shared/chats";

const mockRouter = {
    push: jest.fn(),
    navigate: jest.fn(),
    dismiss: jest.fn(),
    back: jest.fn(),
};
const mockHeader: { title?: string } = {};
let mockTeams: { id: string; name: string }[] = [{ id: "t1", name: "Museum" }];
jest.mock("expo-router", () => {
    const { Pressable, TextInput } = jest.requireActual("react-native");
    const Stack = {
        Screen: ({ options }: { options: { title: string } }) => {
            mockHeader.title = options.title;
            return null;
        },
        SearchBar: (props: { placeholder: string; onChangeText: (event: object) => void }) => (
            <TextInput
                accessibilityLabel={props.placeholder}
                onChangeText={(text: string) => props.onChangeText({ nativeEvent: { text } })}
            />
        ),
        Toolbar: Object.assign(({ children }: { children: unknown }) => children, {
            Button: (props: { accessibilityLabel: string; onPress: () => void }) => (
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={props.accessibilityLabel}
                    onPress={props.onPress}
                />
            ),
        }),
    };
    return {
        Stack,
        useRouter: () => mockRouter,
        Color: {},
        get router() {
            return mockRouter;
        },
    };
});
jest.mock("@/features/data/data", () => ({ useDataState: jest.fn(), retryData: jest.fn() }));
jest.mock("@/features/teams/use-teams", () => ({
    useTeams: () => ({ teams: mockTeams, open: mockTeams[0] }),
}));
jest.mock("@/features/session/session", () => {
    const wipers: (() => Promise<void>)[] = [];
    return {
        session: {
            state: { status: "restoring" },
            addWiper: (wiper: () => Promise<void>) => wipers.push(wiper),
            wipers,
        },
        useSessionState: () => ({ status: "signed-in", account: { userId: "me", teamId: "t1" } }),
    };
});
jest.mock("@/platform/shared-in", () => ({
    takeShared: jest.fn(async () => null),
    clearShared: jest.fn(async () => {}),
}));
jest.mock("@/platform/pick", () => ({
    keepPicked: jest.fn(() => jest.fn()),
    discard: jest.fn(),
    prepare: jest.fn(async (original: object) => original),
}));

const chats = [
    { id: "c-ben", kind: 1, dmPartner: { userId: "ben", userName: "Ben Okafor" } },
    { id: "c-design", kind: 2, title: "Design" },
] as unknown as Chat[];
const saveDraft = jest.fn(async (_id: string, _text: string) => {});
const add = jest.fn(async (_key: string, _files: object[]) => ({
    tooLarge: [] as string[],
    tooMany: false,
    limit: 25,
}));
const take = jest.fn();
const kept = jest.fn(async () => {});
let drafts: Record<string, string> = {};

const nobody = new Set<string>();
const data = {
    chats: { subscribe: () => () => {}, get: () => list, saveDraft, refresh: jest.fn() },
    presence: { subscribe: () => () => {}, get: () => nobody },
    outgoing: {
        add,
        expect: () => () => {},
        chosen: () => [],
        remove: jest.fn(),
        take: () => ({ files: add.mock.calls.flatMap(([, files]) => files), kept }),
    },
    capture: { take },
};
let list = { chats, drafts, status: "ready", offline: false };

const page: SharedIn = {
    text: "Opening hours",
    link: "https://www.example.com/visit/hours",
    files: [],
    missed: 0,
    at: 2,
};
const photo = (name: string) => ({ uri: `file:///x/${name}`, name, mime: "image/png" });
const photos: SharedIn = {
    text: "",
    link: "",
    files: [photo("IMG_1.png"), photo("IMG_2.png")],
    missed: 0,
    at: 1,
};

const wipe = () =>
    Promise.all(
        (session as unknown as { wipers: (() => Promise<void>)[] }).wipers.map((one) => one())
    );

let alert: jest.SpyInstance;
beforeEach(async () => {
    jest.clearAllMocks();
    alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await wipe();
    jest.clearAllMocks();
    drafts = {};
    list = { chats, drafts, status: "ready", offline: false };
    mockTeams = [{ id: "t1", name: "Museum" }];
    jest.mocked(useDataState).mockReturnValue({ status: "ready", data } as never);
    jest.mocked(takeShared).mockResolvedValue(null);
});

const row = (name: string) => screen.getByRole("button", { name });

test("a page goes into the field of the chat that is chosen, and is not sent", async () => {
    setTestShare(page);
    await render(<ShareScreen />);
    expect(screen.getByLabelText("Opening hours. example.com")).toBeOnTheScreen();
    await fireEvent.press(row("Design"));
    expect(saveDraft).toHaveBeenCalledWith(
        "c-design",
        "Opening hours\nhttps://www.example.com/visit/hours"
    );
    expect(mockRouter.dismiss).toHaveBeenCalledTimes(1);
    expect(mockRouter.navigate).toHaveBeenCalledWith("/chat/c-design");
    expect(hasShared()).toBe(false);
});

test("what was typed in that chat stays before it", async () => {
    list = { ...list, drafts: { "c-design": "Look:" } };
    setTestShare({ ...page, link: "" });
    await render(<ShareScreen />);
    await fireEvent.press(row("Design"));
    expect(saveDraft).toHaveBeenCalledWith("c-design", "Look:\nOpening hours");
});

test("pictures are chosen for the next message there, and leave the draft alone", async () => {
    setTestShare(photos);
    await render(<ShareScreen />);
    expect(screen.getByText("2 photos")).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Chats" })).toBeOnTheScreen();
    await fireEvent.press(row("Ben Okafor"));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(2));
    expect(add.mock.calls.map(([key]) => key)).toEqual(["c-ben", "c-ben"]);
    expect(saveDraft).not.toHaveBeenCalled();
});

test("a second tap while it closes brings nothing: it goes to one chat only", async () => {
    setTestShare(page);
    await render(<ShareScreen />);
    const design = row("Design");
    await fireEvent.press(row("Ben Okafor"));
    await fireEvent.press(design);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(mockRouter.navigate).toHaveBeenCalledTimes(1);
});

test("a new task gets the title, the address and the files", async () => {
    setTestShare(page);
    const view = await render(<ShareScreen />);
    await fireEvent.press(row("New task"));
    expect(take).toHaveBeenLastCalledWith({
        kind: "task",
        text: "Opening hours",
        project: null,
        source: { href: "https://www.example.com/visit/hours", from: "Link" },
    });
    expect(mockRouter.navigate).toHaveBeenCalledWith("/capture");
    await view.unmount();

    setTestShare({ ...photos, files: [photo("contract.pdf")] });
    jest.mocked(add).mockClear();
    await render(<ShareScreen />);
    await fireEvent.press(row("New task"));
    await waitFor(() => expect(take).toHaveBeenCalledTimes(2));
    expect(take.mock.calls[1]![0]).toMatchObject({ files: [{ name: "contract.pdf" }] });
    expect(kept).toHaveBeenCalled();
});

test("a document gives the task its name, a photo does not", async () => {
    const document = { uri: "file:///x/a.pdf", name: "Lease 2027.pdf", mime: "application/pdf" };
    setTestShare({ ...photos, files: [document] });
    const view = await render(<ShareScreen />);
    await fireEvent.press(row("New task"));
    await waitFor(() => expect(take).toHaveBeenCalledTimes(1));
    expect(take.mock.calls[0]![0].text).toBe("Lease 2027");
    await view.unmount();
    setTestShare(photos);
    await render(<ShareScreen />);
    await fireEvent.press(row("New task"));
    await waitFor(() => expect(take).toHaveBeenCalledTimes(2));
    expect(take.mock.calls[1]![0].text).toBe("");
});

test("the search finds a chat by its name, and says when there is none", async () => {
    setTestShare(page);
    await render(<ShareScreen />);
    await fireEvent.changeText(screen.getByLabelText("Search chats"), "oka");
    expect(row("Ben Okafor")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Design" })).toBeNull();
    expect(screen.queryByRole("button", { name: "New task" })).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Search chats"), "zzz");
    expect(screen.getByText("No chats found")).toBeOnTheScreen();
});

test("closed or pulled down, it is gone from the phone", async () => {
    setTestShare(photos);
    const view = await render(<ShareScreen />);
    await fireEvent.press(row("Close"));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(pick.discard).toHaveBeenCalledTimes(2);
    await view.unmount();
    setTestShare(photos);
    const other = await render(<ShareScreen />);
    await other.unmount();
    expect(hasShared()).toBe(false);
    expect(pick.discard).toHaveBeenCalledTimes(4);
});

test("with several teams it says which one is open", async () => {
    setTestShare(page);
    const view = await render(<ShareScreen />);
    expect(mockHeader.title).toBe("Share to");
    await view.unmount();
    mockTeams = [...mockTeams, { id: "t2", name: "Home" }];
    setTestShare(page);
    await render(<ShareScreen />);
    expect(mockHeader.title).toBe("Share to Museum");
});

test("the phone cannot keep the words: it is said", async () => {
    setTestShare(page);
    saveDraft.mockRejectedValueOnce(new Error("full"));
    await render(<ShareScreen />);
    await fireEvent.press(row("Design"));
    expect(alert).toHaveBeenCalledTimes(1);
});

describe("the app comes to the front", () => {
    const listeners: ((state: string) => void)[] = [];
    beforeEach(() => {
        listeners.length = 0;
        jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
            listeners.push(listener as (state: string) => void);
            return { remove: () => {} } as never;
        });
    });

    test("the sheet opens with what was shared last, and what came before it is next", async () => {
        jest.mocked(takeShared).mockResolvedValueOnce(page).mockResolvedValueOnce(photos);
        await render(<ShareHost />);
        await waitFor(() => expect(mockRouter.navigate).toHaveBeenCalledWith("/share"));
        await render(<ShareScreen />);
        expect(screen.getByLabelText("Opening hours. example.com")).toBeOnTheScreen();
        await fireEvent.press(row("Close"));
        expect(mockRouter.back).not.toHaveBeenCalled();
        expect(await screen.findByText("2 photos")).toBeOnTheScreen();
    });

    test("what is shared while the sheet is open is asked about first", async () => {
        setTestShare(photos);
        await render(<ShareHost />);
        await render(<ShareScreen />);
        jest.mocked(takeShared).mockResolvedValueOnce(page);
        await act(async () => listeners.forEach((listener) => listener("active")));
        expect(takeShared).toHaveBeenLastCalledWith(photos.at);
        expect(screen.getByLabelText("Opening hours. example.com")).toBeOnTheScreen();
    });

    test("closed while it is on its way to a task: nothing opens later", async () => {
        let ready = () => {};
        jest.mocked(pick.prepare).mockImplementationOnce(
            (original) => new Promise((done) => (ready = () => done(original as never)))
        );
        setTestShare(photos);
        const view = await render(<ShareScreen />);
        await fireEvent.press(row("New task"));
        await view.unmount();
        await act(async () => ready());
        await waitFor(() => expect(take).toHaveBeenCalledTimes(1));
        expect(mockRouter.dismiss).not.toHaveBeenCalled();
        expect(mockRouter.navigate).not.toHaveBeenCalled();
    });

    test("nothing was shared: nothing opens, then or later", async () => {
        await render(<ShareHost />);
        await act(async () => listeners.forEach((listener) => listener("active")));
        expect(takeShared).toHaveBeenCalledTimes(2);
        expect(mockRouter.navigate).not.toHaveBeenCalled();
    });

    test("it waits until the team's data is there", async () => {
        jest.mocked(useDataState).mockReturnValue({ status: "loading" } as never);
        await render(<ShareHost />);
        expect(takeShared).not.toHaveBeenCalled();
    });
});

test("a sign-out leaves nothing, in the app and in the shared folder", async () => {
    setTestShare(photos);
    await wipe();
    expect(hasShared()).toBe(false);
    expect(clearShared).toHaveBeenCalled();
});

test("the address the extension opens leads nowhere by itself", () => {
    expect(redirectSystemPath({ path: "genos-dev://share", initial: false })).toBeNull();
    expect(redirectSystemPath({ path: "genos://share", initial: true })).toBe("/");
});
