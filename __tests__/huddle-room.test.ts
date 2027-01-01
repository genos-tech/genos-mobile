/** What the settings of huddles make of the call, as the media library is told it. */
import { callSound, createHuddleRoom, openCamera } from "@/platform/huddle-room";
import type { RoomEvents } from "@shared/huddle-call";

jest.mock("@/platform/background", () => {
    const mock = {
        chosen: false,
        changed: () => {},
        on: () => mock.chosen,
        onChange: (listener: () => void) => {
            mock.changed = listener;
        },
    };
    return { phoneBackground: mock };
});
const mockBackground = () =>
    jest.requireMock<{ phoneBackground: { chosen: boolean; changed: () => void } }>(
        "@/platform/background"
    ).phoneBackground;
/** A camera the phone opens, as the media library gets it. */
const mockCameras: { readyState: string; _setVideoEffect: jest.Mock }[] = [];
function mockStream() {
    const camera = { readyState: "live", _setVideoEffect: jest.fn() };
    mockCameras.push(camera);
    return { getVideoTracks: () => [camera] };
}
const mockSound = jest.fn();
const mockRooms: { options: Record<string, unknown>; local: Record<string, jest.Mock> }[] = [];
const mockTrack = { stop: jest.fn(), restartTrack: jest.fn(async (_: unknown) => {}) };
const mockCreate = jest.fn(async (_: unknown) => mockTrack);
jest.mock("@livekit/react-native", () => ({
    AudioSession: {},
    registerGlobals: () => {
        Object.defineProperty(globalThis.navigator, "mediaDevices", {
            configurable: true,
            value: { getUserMedia: async () => mockStream() },
        });
    },
    setupIOSAudioManagement: (...all: unknown[]) => mockSound(...all),
    VideoTrack: () => null,
}));
const mockAvailable = jest.fn(async (_: unknown) => {});
const mockSession = { audioSessionDidActivate: jest.fn(), audioSessionDidDeactivate: jest.fn() };
jest.mock("@livekit/react-native-webrtc", () => ({
    AudioDeviceModule: { setEngineAvailability: (now: unknown) => mockAvailable(now) },
    AudioEngineAvailability: { none: "none", default: "all" },
    RTCAudioSession: {
        audioSessionDidActivate: () => mockSession.audioSessionDidActivate(),
        audioSessionDidDeactivate: () => mockSession.audioSessionDidDeactivate(),
    },
}));
jest.mock("livekit-client", () => ({
    createLocalVideoTrack: (options: unknown) => mockCreate(options),
    DisconnectReason: {},
    LogLevel: {},
    RoomEvent: {},
    setLogLevel: () => {},
    Track: { Source: { Camera: "camera", ScreenShare: "screen" } },
    VideoPresets: {
        h360: { resolution: { height: 360 } },
        h720: { resolution: { height: 720 } },
        h1080: { resolution: { height: 1080 } },
    },
    Room: class {
        localParticipant = {
            setCameraEnabled: jest.fn(async () => {}),
            setScreenShareEnabled: jest.fn(async () => {}),
            getTrackPublication: jest.fn(() => ({ videoTrack: mockTrack })),
        };
        constructor(options: Record<string, unknown>) {
            mockRooms.push({ options, local: this.localParticipant });
        }
        on() {}
    },
}));

beforeEach(() => {
    jest.clearAllMocks();
    mockRooms.length = 0;
});
const events = {} as RoomEvents;

test.each([
    ["low", 360],
    ["standard", 720],
    ["high", 1080],
] as const)(
    "%s quality is what the camera sends, before and in the call",
    async (quality, height) => {
        const { picture } = await openCamera({ camera: "front", quality });
        expect(mockCreate).toHaveBeenCalledWith({ resolution: { height }, facingMode: "user" });
        expect(picture.mirrored).toBe(true);
        const room = createHuddleRoom(events, { camera: "front", quality, speaker: true });
        expect(mockRooms[0]!.options.videoCaptureDefaults).toEqual({ resolution: { height } });
        // The other camera sends the same.
        await room.turnCamera();
        expect(mockTrack.restartTrack).toHaveBeenCalledWith({
            resolution: { height },
            facingMode: "environment",
        });
    }
);

test("the camera on the back starts, not as in a mirror, and turns to the front", async () => {
    const { picture } = await openCamera({ camera: "back", quality: "standard" });
    expect(mockCreate.mock.calls[0]![0]).toMatchObject({ facingMode: "environment" });
    expect(picture.mirrored).toBe(false);
    const room = createHuddleRoom(events, { camera: "back", quality: "standard", speaker: true });
    await room.setCamera(true);
    expect(mockRooms[0]!.local.setCameraEnabled).toHaveBeenCalledWith(true, {
        facingMode: "environment",
    });
    await room.turnCamera();
    expect(mockTrack.restartTrack.mock.calls[0]![0]).toMatchObject({ facingMode: "user" });
});

test("the sound of each call is set up before it starts, speaker or ear", () => {
    const of = (speaker: boolean) =>
        createHuddleRoom(events, { camera: "front", quality: "standard", speaker });
    of(false);
    of(true);
    // At the ear also while one only listens, which iOS plays over the speaker by itself.
    const atTheEar = expect.objectContaining({
        audioCategory: "playAndRecord",
        audioMode: "voiceChat",
        audioCategoryOptions: expect.not.arrayContaining(["defaultToSpeaker"]),
    });
    expect(mockSound.mock.calls).toEqual([
        [false, { recording: atTheEar, playout: atTheEar }],
        [true],
    ]);
});

test("the phone's screen is sent in a way that also works while another app is in front", async () => {
    const room = createHuddleRoom(events, { camera: "front", quality: "standard", speaker: true });
    await room.setScreen!(true);
    // iOS gives its own encoder, which H.264 needs, only to the app in front.
    expect(mockRooms[0]!.local.setScreenShareEnabled).toHaveBeenCalledWith(
        true,
        { audio: false },
        expect.objectContaining({ videoCodec: "vp8", simulcast: false })
    );
});

test("on iOS's own call screen the sound waits until iOS gives it", async () => {
    await callSound.hold();
    expect(mockAvailable.mock.calls).toEqual([["none"]]);
    expect(mockSession.audioSessionDidActivate).not.toHaveBeenCalled();
    await callSound.given();
    // The media library is told first: it would turn the sound on itself otherwise.
    expect(mockSession.audioSessionDidActivate.mock.invocationCallOrder[0]).toBeLessThan(
        mockAvailable.mock.invocationCallOrder[1]!
    );
    expect(mockAvailable).toHaveBeenLastCalledWith("all");
    await callSound.taken();
    expect(mockSession.audioSessionDidDeactivate).toHaveBeenCalledTimes(1);
    expect(mockAvailable).toHaveBeenLastCalledWith("none");
    await callSound.free();
    expect(mockAvailable).toHaveBeenLastCalledWith("all");
});

test("every camera gets the chosen background before its pictures are given to anybody", async () => {
    const open = () => navigator.mediaDevices.getUserMedia({ video: true });
    await open();
    expect(mockCameras.at(-1)!._setVideoEffect).not.toHaveBeenCalled();
    mockBackground().chosen = true;
    // Chosen while that camera is open.
    mockBackground().changed();
    expect(mockCameras.at(-1)!._setVideoEffect).toHaveBeenCalledWith("genos-background");
    // The library opens it anew, after a mute or a turn.
    await open();
    expect(mockCameras.at(-1)!._setVideoEffect).toHaveBeenCalledWith("genos-background");
    // A second camera (the window before another huddle) over the one of the call: choosing or
    // closing there, the older one is never left on its own, which would show the room.
    const [older, newer] = mockCameras.slice(-2);
    older!._setVideoEffect.mockClear();
    newer!._setVideoEffect.mockClear();
    mockBackground().changed();
    expect(older!._setVideoEffect).toHaveBeenCalled();
    expect(older!._setVideoEffect.mock.invocationCallOrder[0]).toBeLessThan(
        newer!._setVideoEffect.mock.invocationCallOrder[0]!
    );
    // "None" chosen, and the window closed: the call's camera gets it back, or it would freeze.
    mockBackground().chosen = false;
    older!._setVideoEffect.mockClear();
    newer!.readyState = "ended";
    mockBackground().changed();
    expect(older!._setVideoEffect).toHaveBeenCalledWith("genos-background");
});
