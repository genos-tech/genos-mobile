/** What a huddle shows, and what its buttons do. The media library itself needs an iPhone. */
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { AccessibilityInfo, Alert, Vibration } from "react-native";

import { CallMark } from "@/features/huddle/call-mark";
import { CallScreen } from "@/features/huddle/call-screen";
import { openCall, openHuddles, startHuddles, stopHuddles } from "@/features/huddle/huddle";
import { HuddleButton, useInThisCall } from "@/features/huddle/huddle-button";
import { startPhoneCalls } from "@/features/huddle/phone-host";
import { PeopleSheet } from "@/features/huddle/people-sheet";
import { LiveBar } from "@/features/huddle/live-bar";
import { BackgroundRow } from "@/features/huddle/background-row";
import { saveHuddlePrefs } from "@/features/huddle/prefs";
import { RingCard } from "@/features/huddle/ring-card";
import { HuddleSettingsScreen } from "@/features/huddle/settings-screen";
import { StartScreen } from "@/features/huddle/start-screen";
import { ThingsSheet } from "@/features/huddle/things";
import { timeOf } from "@/features/huddle/time";
import { useOnCall } from "@/features/huddle/use-things";
import { hideToast, useToast } from "@/features/safety/toast";
import { CATALOGS } from "@/i18n";
import { phoneCalls, type PhoneCall, type PhoneState } from "@/platform/phone-calls";
import { phoneScreen } from "@/platform/screen-share";
import { DeviceFailed, type RoomEvents, type RoomPerson } from "@shared/huddle-call";
import type { SharedThing } from "@shared/huddle-things";
import { type CallPrefs, NEW_PREFS } from "@shared/huddle-prefs";
import { HuddleRefused } from "@shared/huddles";

import { chooseFrom } from "./helpers/menu";

const mockRouter = { back: jest.fn(), dismissTo: jest.fn(), push: jest.fn() };
let mockPath = "/";
jest.mock("expo-router", () => ({
    router: { navigate: jest.fn(), push: jest.fn(), back: jest.fn(), dismissTo: jest.fn() },
    Stack: { SearchBar: () => null, Toolbar: Object.assign(() => null, { Button: () => null }) },
    useRouter: () => mockRouter,
    useIsFocused: () => true,
    usePathname: () => mockPath,
    useFocusEffect: (effect: () => void) =>
        jest.requireActual("react").useEffect(effect, [effect]),
    useGlobalSearchParams: () => ({}),
}));
const mockKept = new Map<string, unknown>();
jest.mock("@/platform/kept-text", () => ({
    kept: (key: string) => mockKept.get(key),
    keep: (key: string, text: string) => mockKept.set(key, text),
}));
jest.mock("@/platform/phone-calls", () => {
    const phoneCalls = {
        built: true,
        say: (_: PhoneState) => {},
        onChange: (heard: (state: PhoneState) => void) => void (phoneCalls.say = heard),
        state: async () => ({ sound: false }),
        joined: async () => {},
        left: async () => {},
        mute: async () => {},
    };
    return { phoneCalls };
});
jest.mock("@/platform/screen-share", () => {
    const phoneScreen = {
        built: true,
        say: (_: boolean) => {},
        onChange: (heard: (shared: boolean) => void) => void (phoneScreen.say = heard),
        choose: jest.fn(async () => {}),
        stop: jest.fn(async () => {}),
    };
    return { phoneScreen };
});
jest.mock("expo-keep-awake", () => ({ useKeepAwake: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("react-native-screens", () => ({
    FullWindowOverlay: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("@/features/safety/use-safety", () => ({ useBlockedIds: () => new Set<string>() }));
jest.mock("@/features/session/session", () => ({
    api: null,
    useSessionState: () => ({
        status: "signed-in",
        account: { userId: "me", name: "Mika Lund", teamId: "t1" },
    }),
}));
jest.mock("@/features/chats/use-chats", () => ({
    useChat: (id: string) => mockChat && { id, kind: 2, ...mockChat },
}));
jest.mock("@/features/pictures/use-picture", () => ({
    usePicture: () => ({ uri: null, onLost: jest.fn() }),
}));

/** `say`: what iOS tells of it. */
const iOS = phoneScreen as typeof phoneScreen & { say: (shared: boolean) => void };
const callScreen = phoneCalls as typeof phoneCalls & { say: (state: PhoneState) => void };
const NAMES = new Map([
    ["me", "Mika Lund"],
    ["ben", "Ben Okafor"],
    ["clara", "Clara Lind"],
]);
const place = (userId: string) => ({ id: `place-${userId}`, userId });

let events: RoomEvents;
/** What the call was opened with. */
let roomPrefs: CallPrefs;
let notices: unknown;
const write = jest.fn(async (settings: Record<string, unknown>) => {
    notices = { ...(notices as object), category_settings: settings };
});
const openCamera = jest.fn(async (_: unknown): Promise<never> => {
    throw new DeviceFailed("blocked");
});
let there: string[];
let speaking: string | null;
let device: Error | null;
const join = jest.fn();
const dismiss = jest.fn(async () => {});
const stay = jest.fn(async () => {});
const ringable = jest.fn(async () => ["clara", "ben"]);
const ring = jest.fn(async (_huddle: string, _user: string) => {});
let sent: string[];
let onCall: SharedThing[];
const putOn = jest.fn(async () => {});
const takeOff = jest.fn(async () => {});
let mockChat: Record<string, unknown> | null;
const chooseSpeaker = jest.fn(async () => {});

/** Huddles as the server's list has them, with `others` in the group's one. */
async function setUp({
    others = [] as string[],
    kind = 2,
    age = 1,
    max = 25,
    missed = [] as unknown[],
} = {}) {
    there = others;
    const huddle = {
        huddleId: "h1",
        channelId: "c1",
        channelKind: kind,
        participants: others.map(place),
        maxParticipants: max,
        ageSeconds: age,
    };
    join.mockResolvedValue({ huddle, participantId: "p-me", url: "wss://x", token: "t" });
    let mic = false;
    let shares = false;
    const person = (id: string, isMe: boolean): RoomPerson<never> => ({
        id,
        isMe,
        speaking: id === speaking,
        micOn: isMe ? mic : id !== "place-clara",
        camera: null,
        screen: isMe && shares ? ({} as never) : null,
    });
    startHuddles(
        "me",
        { blocked: () => new Set(), name: () => undefined },
        {
            names: NAMES,
            notices: { read: async () => notices, write },
            titleOf: async ({ id }) => {
                if (id === 7) throw new Error("offline");
                return id === 5 ? "Opening hours" : null;
            },
            server: {
                live: async () => ({ huddles: others.length ? [huddle] : [], missed }),
                join,
                stay,
                dismiss,
                ringable,
                ring,
                things: async () => onCall,
                putOn,
                takeOff,
            },
            media: {
                createHuddleRoom: (given, prefs) => {
                    events = given;
                    roomPrefs = prefs;
                    return {
                        connect: async () => {},
                        people: () => [
                            ...there.map((user) => person(`place-${user}`, false)),
                            person("p-me", true),
                        ],
                        setMicrophone: async (on) => {
                            if (device) throw device;
                            mic = on;
                        },
                        setCamera: async () => {},
                        turnCamera: async () => {},
                        setScreen: async (on) => {
                            if (on && device) throw device;
                            shares = on;
                        },
                        canSend: () => true,
                        send: async (text) => void sent.push(text),
                        leave: () => {},
                    };
                },
                openCamera,
                chooseSpeaker,
                HuddleVideo: () => <></>,
            },
        }
    );
    await act(async () => openHuddles()!.refresh());
}

const enter = () =>
    act(async () => {
        await openCall()!.enter("c1", "Design", { microphone: true, camera: false });
    });
/** The screen measures its room first. */
async function drawCall() {
    const drawn = await render(<CallScreen />);
    const area = screen.root!.queryAll((node) => typeof node.props.onLayout === "function")[0]!;
    await fireEvent(area, "layout", { nativeEvent: { layout: { width: 360, height: 600 } } });
    return drawn;
}

beforeEach(() => {
    jest.clearAllMocks();
    saveHuddlePrefs(NEW_PREFS);
    notices = { master_enabled: true, enable_chats: true, category_settings: { chats: false } };
    speaking = null;
    sent = [];
    onCall = [];
    mockChat = { title: "Design", unreadCount: 0 };
    device = null;
    mockPath = "/";
});
afterEach(async () => {
    await act(async () => {
        stopHuddles();
        hideToast();
    });
});

test("the headset opens the window before a huddle, and a chat drops it in one's own call", async () => {
    await setUp();
    const { result } = await renderHook(() => useInThisCall("c1"));
    await render(<HuddleButton channelId="c1" />);
    await fireEvent.press(screen.getByLabelText("Start call"));
    expect(router.navigate).toHaveBeenLastCalledWith("/huddle?chat=c1");
    expect(result.current).toBe(false);
    await enter();
    expect(result.current).toBe(true);
});

test("a chat says that a huddle runs, and leads into it", async () => {
    await setUp({ others: ["ben", "clara"] });
    await render(<LiveBar channelId="c1" userId="me" />);
    expect(screen.getByText("Call, 2 people in it")).toBeOnTheScreen();
    await fireEvent.press(screen.getByLabelText("Join"));
    expect(router.navigate).toHaveBeenLastCalledWith("/huddle?chat=c1&join=1");
    await enter();
    // One is in it: nothing more to join.
    expect(screen.queryByLabelText("Join")).toBeNull();
});

test("a full huddle offers no way in", async () => {
    await setUp({ others: ["ben", "clara"], max: 2 });
    await render(<LiveBar channelId="c1" userId="me" />);
    expect(screen.getByText("This call is full (2 people)")).toBeOnTheScreen();
    expect(screen.queryByLabelText("Join")).toBeNull();
});

describe("the window before a huddle", () => {
    test("nobody is called before Start, which opens the call", async () => {
        await setUp();
        await render(<StartScreen channelId="c1" join={false} />);
        expect(screen.getByText("Start a call")).toBeOnTheScreen();
        expect(join).not.toHaveBeenCalled();
        await fireEvent.press(screen.getByLabelText("Mute"));
        expect(screen.getByText("Your microphone is off")).toBeOnTheScreen();
        await fireEvent.press(screen.getByLabelText("Start"));
        expect(join).toHaveBeenCalledWith("c1");
        expect(mockRouter.dismissTo).toHaveBeenCalledWith("/call");
        await act(async () => {});
        expect(
            openCall()!
                .get()!
                .people.find((person) => person.isMe)!.micOn
        ).toBe(false);
    });

    test("a no is said there, and it can be tried again", async () => {
        await setUp({ others: ["ben"] });
        join.mockRejectedValueOnce(new HuddleRefused("full"));
        await render(<StartScreen channelId="c1" join />);
        await fireEvent.press(screen.getByLabelText("Join"));
        expect(screen.getByText("This call is full.")).toBeOnTheScreen();
        expect(mockRouter.dismissTo).not.toHaveBeenCalled();
        await fireEvent.press(screen.getByLabelText("Join"));
        expect(mockRouter.dismissTo).toHaveBeenCalledWith("/call");
    });

    test("closed while it was starting: no call goes on unseen", async () => {
        await setUp();
        let answer = (_: unknown) => {};
        const joined = await join("c1");
        join.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
        await render(<StartScreen channelId="c1" join={false} />);
        await fireEvent.press(screen.getByLabelText("Start"));
        await screen.unmount();
        await act(async () => answer(joined));
        expect(openCall()!.get()).toBeNull();
        expect(mockRouter.dismissTo).not.toHaveBeenCalled();
    });

    test("a camera that iOS does not give leads to the Settings", async () => {
        await setUp();
        await render(<StartScreen channelId="c1" join={false} />);
        await fireEvent.press(screen.getByLabelText("Turn camera on"));
        expect(await screen.findByText("Genos can’t use your camera")).toBeOnTheScreen();
        expect(screen.getByLabelText("Open Settings")).toBeOnTheScreen();
    });
});

test("a background is chosen from small pictures, the chosen one marked", async () => {
    await setUp();
    await render(<BackgroundRow place={{ first: true, last: true }} />);
    const hills = () => screen.getByRole("button", { name: "Hills at dusk" });
    expect(hills()).not.toBeSelected();
    await fireEvent.press(hills());
    expect(hills()).toBeSelected();
    expect(screen.getByRole("button", { name: "None" })).not.toBeSelected();
});

describe("the call", () => {
    test("who is there, who speaks, and who is muted", async () => {
        speaking = "place-ben";
        await setUp({ others: ["ben", "clara"] });
        await enter();
        await drawCall();
        expect(screen.getByLabelText("Ben Okafor is speaking")).toBeOnTheScreen();
        expect(screen.getByLabelText("Clara Lind, microphone off")).toBeOnTheScreen();
        expect(screen.getByLabelText("You")).toBeOnTheScreen();
        await fireEvent.press(screen.getByLabelText("Mute"));
        expect(screen.getByLabelText("You, microphone off")).toBeOnTheScreen();
        expect(screen.getByLabelText("Unmute")).toBeOnTheScreen();
        await fireEvent.press(screen.getByLabelText("Choose speaker"));
        expect(chooseSpeaker).toHaveBeenCalled();
    });

    test("putting it away goes on with the call, leaving ends it", async () => {
        await setUp({ others: ["ben"] });
        await enter();
        await drawCall();
        await fireEvent.press(screen.getByLabelText("Minimize"));
        expect(mockRouter.back).toHaveBeenCalledTimes(1);
        expect(openCall()!.get()).not.toBeNull();
        await fireEvent.press(screen.getByLabelText("Leave"));
        expect(openCall()!.get()).toBeNull();
        expect(mockRouter.back).toHaveBeenCalledTimes(2);
    });

    test("the phone's screen: iOS starts it, and the call says it and stops it", async () => {
        await setUp({ others: ["ben"] });
        await enter();
        await drawCall();
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        await fireEvent.press(screen.getByLabelText("Share screen"));
        const [, text, buttons] = alert.mock.calls[0]!;
        expect(text).toContain("notifications too");
        expect(iOS.choose).not.toHaveBeenCalled();
        await act(async () => buttons!.at(-1)!.onPress!());
        expect(iOS.choose).toHaveBeenCalledWith(expect.stringContaining("call"));
        // Nothing is shown before the person starts it in the window of iOS.
        expect(screen.queryByText("You are sharing your screen")).toBeNull();
        await act(async () => iOS.say(true));
        expect(screen.getByText("You are sharing your screen")).toBeOnTheScreen();
        // Not inside itself.
        expect(screen.queryByLabelText(/’s screen/)).toBeNull();
        expect(screen.getAllByLabelText("Stop sharing")).toHaveLength(2);
        await fireEvent.press(screen.getAllByLabelText("Stop sharing")[0]!);
        expect(iOS.stop).toHaveBeenLastCalledWith();
        expect(screen.queryByText("You are sharing your screen")).toBeNull();
        // Stopped at iOS's own red sign.
        await act(async () => iOS.say(true));
        await act(async () => iOS.say(false));
        expect(screen.queryByText("You are sharing your screen")).toBeNull();
    });

    test("a screen that the call does not take is not shown by iOS either", async () => {
        await setUp({ others: ["ben"] });
        await enter();
        device = new Error("no");
        const { result } = await renderHook(useToast);
        await act(async () => iOS.say(true));
        expect(iOS.stop).toHaveBeenLastCalledWith();
        expect(result.current?.text).toBe("Your screen could not be shared. Try again.");
    });

    test("started with no call open, iOS says that it needs one", async () => {
        await setUp({ others: ["ben"] });
        await act(async () => iOS.say(true));
        expect(iOS.stop).toHaveBeenLastCalledWith(true);
    });

    test("alone, with a way to stay", async () => {
        await setUp();
        await enter();
        await drawCall();
        expect(screen.getByText("Only you are here. Ends in 10 min")).toBeOnTheScreen();
        await fireEvent.press(screen.getByLabelText("Stay"));
        expect(stay).toHaveBeenCalledWith("h1");
    });

    test("a refused microphone leads to the Settings", async () => {
        device = new DeviceFailed("blocked");
        await setUp({ others: ["ben"] });
        await enter();
        await drawCall();
        expect(screen.getByText("Genos can’t use your microphone")).toBeOnTheScreen();
        expect(screen.getByLabelText("Open Settings")).toBeOnTheScreen();
    });

    test("on another device: it can be moved here", async () => {
        await setUp({ others: ["ben"] });
        await enter();
        await drawCall();
        await act(async () => events.onClosed("moved"));
        expect(screen.getByText("This call is on your other device")).toBeOnTheScreen();
        expect(screen.queryByLabelText("Mute")).toBeNull();
        await fireEvent.press(screen.getByLabelText("Move it here"));
        await act(async () => {});
        expect(screen.getByLabelText("Mute")).toBeOnTheScreen();
    });

    test("a reaction shows on the button and on one's picture, and the tray goes", async () => {
        await setUp({ others: ["ben"] });
        await enter();
        await drawCall();
        const press = (label: string) => fireEvent.press(screen.getByLabelText(label));
        await press("React");
        await press("React with 🎉");
        expect(sent.at(-1)).toBe('{"t":"react","e":"🎉"}');
        expect(screen.queryByLabelText("Raise hand")).toBeNull();
        expect(screen.getAllByText("🎉")).toHaveLength(2);
        await press("React");
        await press("Raise hand");
        expect(screen.getByLabelText("You, hand raised")).toBeOnTheScreen();
        await press("React");
        await press("Lower hand");
        expect(screen.getByLabelText("You")).toBeOnTheScreen();
        await press("React");
        const outside = screen.getByTestId("tray-outside", { includeHiddenElements: true });
        await fireEvent.press(outside);
        expect(screen.queryByLabelText("Raise hand")).toBeNull();
    });

    test("a hand of somebody else is on their picture, and read aloud", async () => {
        const said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions");
        await setUp({ others: ["ben"] });
        await enter();
        await drawCall();
        await act(async () => events.onMessage("place-ben", '{"t":"hand","up":true}'));
        expect(screen.getByLabelText("Ben Okafor, hand raised")).toBeOnTheScreen();
        expect(said).toHaveBeenCalledWith("Ben Okafor raised a hand", { queue: true });
    });

    test("who is not here can be rung, one by one", async () => {
        await setUp({ others: ["ben"] });
        await enter();
        await drawCall();
        await fireEvent.press(screen.getByLabelText("People"));
        expect(router.push).toHaveBeenCalledWith("/call-people");
        await screen.unmount();
        await render(<PeopleSheet />);
        expect(await screen.findByLabelText("Not here yet, 1")).toBeOnTheScreen();
        // In the call already, whatever the server's list says.
        expect(screen.queryByLabelText("Ring Ben Okafor")).toBeNull();
        await fireEvent.press(screen.getByLabelText("Ring Clara Lind"));
        expect(ring).toHaveBeenCalledWith("h1", "clara");
        expect(screen.getByText("Ringing…")).toBeOnTheScreen();
        // She comes: the list is asked for again.
        there.push("clara");
        ringable.mockResolvedValueOnce([]);
        await act(async () => {
            openHuddles()!.onEvent("huddle.updated", {
                huddleId: "h1",
                channelId: "c1",
                participants: there.map(place),
            });
            events.onPeople();
        });
        expect(screen.getByText("Everyone in this chat is here.")).toBeOnTheScreen();
        expect(screen.getByLabelText("Clara Lind, microphone off")).toBeOnTheScreen();
    });

    test("nobody was rung: it is said, and can be tried again", async () => {
        await setUp({ others: ["ben"] });
        await enter();
        ringable.mockRejectedValueOnce(new Error("offline"));
        await render(<PeopleSheet />);
        await fireEvent.press(await screen.findByLabelText("Try again"));
        ring.mockRejectedValueOnce(new Error("offline"));
        await fireEvent.press(await screen.findByLabelText("Ring Clara Lind"));
        expect(await screen.findByText("Couldn’t ring Clara Lind. Try again.")).toBeOnTheScreen();
        expect(screen.getByLabelText("Ring Clara Lind")).toBeOnTheScreen();
    });

    test("the list of people goes with the call", async () => {
        await setUp({ others: ["ben"] });
        await enter();
        await render(<PeopleSheet />);
        await act(async () => openCall()!.leave());
        expect(mockRouter.back).toHaveBeenCalled();
    });

    test("the chat of the call is one tap away, and says that something is new there", async () => {
        await setUp({ others: ["ben"] });
        await enter();
        mockChat = { title: "Design", unreadCount: 2 };
        mockPath = "/tasks";
        await render(<CallMark />);
        await screen.unmount();
        await drawCall();
        await fireEvent.press(screen.getByLabelText("Open the chat, new messages"));
        expect(router.push).toHaveBeenLastCalledWith("/chat/c1");
        // It is the screen under the call already: nothing more opens over it.
        await screen.unmount();
        jest.mocked(router.push).mockClear();
        mockPath = "/chat/c1";
        await render(<CallMark />);
        await screen.unmount();
        mockChat = { title: "Design", unreadCount: 0 };
        await drawCall();
        await fireEvent.press(screen.getByLabelText("Open the chat"));
        expect(router.back).toHaveBeenCalled();
        expect(router.push).not.toHaveBeenCalled();
        // Another team is open: its chat is not here.
        await screen.unmount();
        mockChat = null;
        await drawCall();
        expect(screen.queryByLabelText("Open the chat")).toBeNull();
    });

    test("the newest thing on the call stands in it, and leads to all of them", async () => {
        onCall = [
            { kind: "task", id: 5, projectId: 1, sharedBy: "ben" },
            { kind: "note", id: 6, noteType: 3, sharedBy: "me" },
            { kind: "note", id: 7, noteType: 1, sharedBy: "clara" },
        ];
        await setUp({ others: ["ben"] });
        await enter();
        await drawCall();
        await fireEvent.press(
            await screen.findByLabelText("Shared in this call: Opening hours, +2")
        );
        expect(router.push).toHaveBeenLastCalledWith("/call-things");
        await screen.unmount();
        await render(<ThingsSheet />);
        await fireEvent.press(
            await screen.findByLabelText("Opening hours, Task · from Ben Okafor")
        );
        expect(router.push).toHaveBeenLastCalledWith("/task/5");
        expect(screen.getByLabelText("You can’t open this note, Note · from you")).toBeDisabled();
        expect(
            screen.getByLabelText("Couldn’t load it. Tap to try again, Note · from Clara Lind")
        ).toBeEnabled();
        onCall = onCall.slice(1);
        const asked = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        await fireEvent(screen.getByLabelText(/^Opening hours/), "accessibilityAction", {
            nativeEvent: { actionName: "takeOff" },
        });
        // Somebody else put it there: it goes for everyone, so it is asked first.
        expect(takeOff).not.toHaveBeenCalled();
        expect(asked.mock.lastCall![0]).toBe("Remove for everyone?");
        await act(async () => asked.mock.lastCall![2]![1]!.onPress!());
        asked.mockRestore();
        expect(takeOff).toHaveBeenCalledWith("h1", expect.objectContaining({ id: 5 }));
        expect(screen.queryByText("Opening hours")).toBeNull();
    });

    test("a task is put on the call from its own menu, and taken off there", async () => {
        const task = { kind: "task", id: 5, projectId: 1 } as const;
        const { result } = await renderHook(() => useOnCall(task));
        // Without a call there is no such line.
        expect(result.current).toBeNull();
        await setUp({ others: ["ben"] });
        await enter();
        expect(result.current).toMatchObject({ title: "Put on the call" });
        onCall = [{ ...task, sharedBy: "me" }];
        await act(async () => result.current!.run());
        expect(putOn).toHaveBeenCalledWith("h1", task);
        expect(result.current).toMatchObject({ title: "Take off the call" });
    });

    test("an end that the person did not choose is said", async () => {
        const said = jest.fn();
        const Said = () => {
            said(useToast()?.text);
            return null;
        };
        await setUp({ others: ["ben"] });
        await enter();
        await render(<Said />);
        await act(async () => events.onClosed("ended"));
        expect(said).toHaveBeenLastCalledWith("The call ended.");
    });

    test("over the other screens a mark leads back to it", async () => {
        await setUp({ others: ["ben"] });
        const drawn = await render(<CallMark />);
        expect(screen.toJSON()).toBeNull();
        await enter();
        await fireEvent.press(screen.getByLabelText("Open the call, Design"));
        expect(router.navigate).toHaveBeenLastCalledWith("/call");
        await act(async () => iOS.say(true));
        expect(
            screen.getByLabelText("Open the call, Design, You are sharing your screen")
        ).toBeOnTheScreen();
        mockPath = "/call";
        await drawn.rerender(<CallMark key="again" />);
        expect(screen.toJSON()).toBeNull();
    });
});

describe("somebody calls", () => {
    const vibrate = jest.spyOn(Vibration, "vibrate").mockImplementation(() => {});
    const cancel = jest.spyOn(Vibration, "cancel").mockImplementation(() => {});

    test("it rings, and Join leads to the window", async () => {
        await setUp({ others: ["ben"], kind: 1 });
        await render(<RingCard />);
        expect(screen.getByText("Ben Okafor")).toBeOnTheScreen();
        expect(screen.getByText("is calling you")).toBeOnTheScreen();
        expect(vibrate).toHaveBeenCalledTimes(1);
        await fireEvent.press(screen.getByLabelText("Join"));
        expect(router.navigate).toHaveBeenLastCalledWith("/huddle?chat=c1&join=1");
        await enter();
        expect(screen.toJSON()).toBeNull();
        expect(cancel).toHaveBeenCalled();
    });

    test("what rings on iOS's own call screen does not ring a second time in the app", async () => {
        startPhoneCalls();
        await setUp({ others: ["ben"], kind: 1 });
        await render(<RingCard />);
        expect(screen.getByText("is calling you")).toBeOnTheScreen();
        const call = { id: "call-1", stage: "rings", huddle: "h1", channel: "c1" } as PhoneCall;
        await act(async () => callScreen.say({ call, sound: false }));
        expect(screen.toJSON()).toBeNull();
        // Declined there: it does not come back here.
        await act(async () => callScreen.say({ declined: "h1", sound: false }));
        expect(screen.toJSON()).toBeNull();
    });

    test("Not now ends it, on the other devices too", async () => {
        await setUp({ others: ["ben"], kind: 1 });
        await render(<RingCard />);
        await fireEvent.press(screen.getByLabelText("Not now"));
        expect(screen.toJSON()).toBeNull();
        expect(dismiss).toHaveBeenCalledWith("h1");
    });

    test("a missed one offers to call back, and does not buzz", async () => {
        await setUp({ missed: [{ huddleId: "h0", channelId: "c0", callerId: "clara" }] });
        await render(<RingCard />);
        expect(screen.getByText("Missed call")).toBeOnTheScreen();
        expect(vibrate).not.toHaveBeenCalled();
        await fireEvent.press(screen.getByLabelText("Call back"));
        expect(router.navigate).toHaveBeenLastCalledWith("/huddle?chat=c0");
        expect(screen.toJSON()).toBeNull();
    });
});

test("the time of a call", () => {
    expect([0, 61_000, 3_845_000].map(timeOf)).toEqual(["0:00", "1:01", "1:04:05"]);
});

test("no word about a plan or a price", () => {
    for (const { huddle } of Object.values(CATALOGS)) {
        expect(JSON.stringify(huddle)).not.toMatch(
            // "Arrière-plan" is French for a background.
            /upgrade|price|paid|(?<!arrière-)\bplan\b|プラン|料金|有料/i
        );
    }
});

describe("the settings", () => {
    const flip = (name: string | RegExp, on: boolean) =>
        fireEvent(screen.getByRole("switch", { name }), "valueChange", on);
    const settings = async () => {
        const drawn = await render(<HuddleSettingsScreen />);
        await act(async () => {});
        return drawn;
    };
    const me = () =>
        openCall()!
            .get()!
            .people.find((person) => person.isMe)!;

    test("the microphone and the camera start as they say", async () => {
        await setUp();
        const page = await settings();
        await flip("Join with your microphone on", false);
        await flip("Join with your camera on", true);
        await chooseFrom("Camera at the start", "Back");
        await chooseFrom("Video quality", "High (1080p)");
        await page.unmount();
        await render(<StartScreen channelId="c1" join={false} />);
        await act(async () => {});
        expect(screen.getByText("Your microphone is off")).toBeOnTheScreen();
        expect(screen.getByLabelText("Turn camera off")).toBeOnTheScreen();
        expect(openCamera).toHaveBeenCalledWith(
            expect.objectContaining({ camera: "back", quality: "high" })
        );
        await fireEvent.press(screen.getByLabelText("Start"));
        await act(async () => {});
        expect(me().micOn).toBe(false);
        expect(roomPrefs).toMatchObject({ camera: "back", quality: "high", speaker: true });
    });

    test("the sound starts at the ear when the speaker is off", async () => {
        await setUp();
        await settings();
        await flip("Start on the speaker", false);
        await enter();
        expect(roomPrefs.speaker).toBe(false);
        // A call that runs is not changed by the page, which says so.
        expect(screen.getByText("A change counts from your next call.")).toBeOnTheScreen();
    });

    test("without the check, joining goes straight in; starting still shows the window", async () => {
        await setUp({ others: ["ben"] });
        const page = await settings();
        await flip("Check before you join", false);
        await page.unmount();
        const straight = await render(<StartScreen channelId="c1" join />);
        await act(async () => {});
        expect(join).toHaveBeenCalledWith("c1");
        expect(mockRouter.dismissTo).toHaveBeenCalledWith("/call");
        await straight.unmount();
        await act(async () => openCall()!.leave());
        join.mockClear();
        await render(<StartScreen channelId="c1" join={false} />);
        await act(async () => {});
        expect(join).not.toHaveBeenCalled();
        expect(screen.getByLabelText("Mute")).toBeOnTheScreen();
    });

    test("straight in after a tap on a notification waits for the chats, but not for ever", async () => {
        saveHuddlePrefs({ checkOnJoin: false });
        await setUp({ others: ["ben"] });
        const known = mockChat;
        mockChat = null;
        const early = await render(<StartScreen channelId="c1" join />);
        expect(screen.getByText("Joining…")).toBeOnTheScreen();
        expect(join).not.toHaveBeenCalled();
        mockChat = known;
        await early.rerender(<StartScreen channelId="c1" join />);
        await act(async () => {});
        expect(join).toHaveBeenCalledTimes(1);
        expect(mockRouter.dismissTo).toHaveBeenCalledWith("/call");
        await early.unmount();
        await act(async () => openCall()!.leave());

        jest.useFakeTimers();
        mockChat = null;
        await render(<StartScreen channelId="c1" join />);
        await act(async () => jest.advanceTimersByTime(3000));
        jest.useRealTimers();
        mockChat = known;
        expect(screen.getByLabelText("Join")).toBeOnTheScreen();
        expect(join).toHaveBeenCalledTimes(1);
    });

    test("a no on the way straight in brings the window, which says why", async () => {
        saveHuddlePrefs({ checkOnJoin: false });
        await setUp({ others: ["ben"] });
        join.mockRejectedValueOnce(new HuddleRefused("full"));
        await render(<StartScreen channelId="c1" join />);
        await act(async () => {});
        expect(screen.getByText("This call is full.")).toBeOnTheScreen();
        expect(screen.getByLabelText("Join")).toBeOnTheScreen();
    });

    test("somebody in another call sees first what they leave", async () => {
        saveHuddlePrefs({ checkOnJoin: false });
        await setUp({ others: ["ben"] });
        await enter();
        join.mockClear();
        await render(<StartScreen channelId="c2" join />);
        await act(async () => {});
        expect(join).not.toHaveBeenCalled();
        expect(screen.getByText("You leave the call in Design.")).toBeOnTheScreen();
    });

    test("ringing off: the card comes without a buzz, and the other switches stay", async () => {
        const buzz = jest.spyOn(Vibration, "vibrate").mockImplementation(() => {});
        await setUp({ others: ["ben"], kind: 1 });
        await settings();
        await flip("Ring when someone calls you in a direct message", false);
        await flip("Tell you when a call starts in a group or channel", false);
        await act(async () => {});
        expect(write.mock.calls.at(-1)).toEqual([
            { chats: false, huddle_ring: false, huddle_start: false },
        ]);
        await render(<RingCard />);
        expect(screen.getByText("is calling you")).toBeOnTheScreen();
        expect(buzz).not.toHaveBeenCalled();
        buzz.mockRestore();
    });

    test("a change that was not kept goes back and says so", async () => {
        await setUp();
        await settings();
        write.mockRejectedValueOnce(new Error("offline"));
        const ring = "Ring when someone calls you in a direct message";
        await flip(ring, false);
        await act(async () => {});
        expect(screen.getByText("Couldn’t change it. Try again.")).toBeOnTheScreen();
        expect(screen.getByRole("switch", { name: ring }).props.value).toBe(true);
    });

    test("all notifications off: the two cannot be switched, and lead to where they can", async () => {
        notices = { master_enabled: false, enable_chats: true, category_settings: {} };
        await setUp();
        await settings();
        const ring = screen.getByRole("switch", { name: /^Ring when/ });
        expect(ring.props.value).toBe(false);
        expect(ring.props.disabled).toBe(true);
        await fireEvent.press(screen.getByLabelText("Notification settings"));
        expect(mockRouter.push).toHaveBeenCalledWith("/settings?tab=notifications");
    });

    test("settings that did not come can be asked for again", async () => {
        const real = notices;
        notices = null;
        await setUp();
        await settings();
        expect(screen.getByText("Couldn’t load these settings.")).toBeOnTheScreen();
        notices = real;
        await fireEvent.press(screen.getByLabelText("Try again"));
        await act(async () => {});
        expect(screen.getByRole("switch", { name: /^Ring when/ })).toBeOnTheScreen();
    });

    test("the call leads to them", async () => {
        await setUp({ others: ["ben"] });
        await enter();
        await drawCall();
        await fireEvent.press(screen.getByLabelText("Call settings"));
        expect(router.push).toHaveBeenCalledWith("/huddle-settings");
    });
});
