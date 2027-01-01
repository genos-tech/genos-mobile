/**
 * LiveKit, behind the few words the call needs. The only file that imports its libraries.
 * `src/features/huddle/huddle.ts` loads it when a huddle opens and never before: it is large, and it
 * changes globals.
 */
import {
    type AppleAudioConfiguration,
    AudioSession,
    registerGlobals,
    setupIOSAudioManagement,
    VideoTrack,
    type VideoTrackProps,
} from "@livekit/react-native";
import {
    AudioDeviceModule,
    AudioEngineAvailability,
    type MediaStreamTrack as NativeTrack,
    RTCAudioSession,
} from "@livekit/react-native-webrtc";
import {
    createLocalVideoTrack,
    DisconnectReason,
    type LocalVideoTrack,
    LogLevel,
    type Participant,
    Room,
    RoomEvent,
    setLogLevel,
    Track,
    VideoPresets,
    type VideoResolution,
} from "livekit-client";

import {
    type CloseReason,
    DeviceFailed,
    type HuddleRoom,
    type RoomEvents,
    type Trouble,
} from "@shared/huddle-call";
import type { CallPrefs, CameraSide, Quality } from "@shared/huddle-prefs";

import { phoneBackground } from "./background";

// Sets up the sound too: iOS plays and records with its cancelling of echo while a call runs, over
// the speaker or at the ear (`speaker`), and gives the sound back after it.
registerGlobals();
// Its lines can name addresses of the media server. The app logs what it needs to know itself.
setLogLevel(LogLevel.silent);

/** The cameras that were opened and not let go, the newest last. */
let cameras: NativeTrack[] = [];
/** A background was chosen since the app started. */
let veiled = false;
/**
 * Sends the cameras' pictures through the background (`modules/genos-background`). The library has
 * room for it on one camera at a time, and one that loses it sends nothing more. So all of them get
 * it in turn: the newest keeps it, and an older one is silent rather than showing the room. Once
 * used it stays on, also with "None", or a camera that had lost it would stay silent.
 */
function veil() {
    cameras = cameras.filter((track) => track.readyState !== "ended");
    veiled ||= phoneBackground.on();
    if (veiled) cameras.forEach((track) => track._setVideoEffect("genos-background"));
}
// Every camera, also one the library opens again after a mute or a turn, has the background before
// anybody is given its pictures.
const devices = (globalThis.navigator as Partial<Navigator> | undefined)?.mediaDevices;
if (devices) {
    const open = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (constraints) => {
        const stream = await open(constraints);
        const opened = stream.getVideoTracks() as unknown as NativeTrack[];
        if (opened.length > 0) {
            cameras.push(...opened);
            veil();
        }
        return stream;
    };
}
// Chosen during a call: from now on, for the camera that is open.
phoneBackground.onChange(veil);

/** A picture of somebody's camera or screen, for `HuddleVideo` to draw. */
export interface Picture {
    /** Another one when the camera is opened anew. */
    key: string;
    /** All of a screen matters. Of a person, the face does. */
    isScreen: boolean;
    /** One's own face, as in a mirror. */
    mirrored: boolean;
    ref: VideoTrackProps["trackRef"];
}

type Facing = "user" | "environment";

export function closeReasonOf(reason: DisconnectReason | undefined): CloseReason {
    switch (reason) {
        case DisconnectReason.DUPLICATE_IDENTITY:
            return "moved";
        case DisconnectReason.PARTICIPANT_REMOVED:
            return "removed";
        case DisconnectReason.ROOM_DELETED:
        case DisconnectReason.ROOM_CLOSED:
            return "ended";
        default:
            return "lost";
    }
}

export function troubleOf(error: unknown): Trouble {
    switch ((error as { name?: unknown } | null)?.name) {
        // The library's own name for a "no" to the permission.
        case "SecurityError":
        case "NotAllowedError":
        case "PermissionDeniedError":
            return "blocked";
        case "NotFoundError":
        case "DevicesNotFoundError":
        case "OverconstrainedError":
            return "missing";
        case "NotReadableError":
        case "TrackStartError":
            return "busy";
        default:
            return "other";
    }
}

async function device(change: Promise<unknown>): Promise<void> {
    try {
        await change;
    } catch (error) {
        throw new DeviceFailed(troubleOf(error));
    }
}

/** A blip that mends itself this fast is not worth a word. */
const BLIP_MS = 1500;
/** The messages of this app in a call: the web's own name for them. */
const TOPIC = "genos";
/** Ours are far shorter. */
const MAX_BYTES = 100;
/** What the camera sends. The web's own three. */
const SENT: Record<Quality, { resolution: VideoResolution }> = {
    low: { resolution: VideoPresets.h360.resolution },
    standard: { resolution: VideoPresets.h720.resolution },
    high: { resolution: VideoPresets.h1080.resolution },
};
/**
 * As a phone call, also for who only listens: without a microphone iOS plays over the speaker. This
 * does not ask for the microphone, which comes with its first use.
 */
const AT_THE_EAR: AppleAudioConfiguration = {
    audioCategory: "playAndRecord",
    audioCategoryOptions: [
        "mixWithOthers",
        "allowBluetooth",
        "allowBluetoothA2DP",
        "allowAirPlay",
    ],
    audioMode: "voiceChat",
};
/**
 * This phone's screen. iOS lets no app outside the front use its own encoder, and that is when a
 * screen is worth showing: VP8 is encoded without it. As often as the extension gives a picture.
 */
const MY_SCREEN = {
    videoCodec: "vp8",
    simulcast: false,
    screenShareEncoding: { maxBitrate: 1_500_000, maxFramerate: 10 },
} as const;
const FACING: Record<CameraSide, Facing> = { front: "user", back: "environment" };

/** The system's own list of where the sound goes: the phone, its speaker, headphones, a car. */
export const chooseSpeaker = (): Promise<void> => AudioSession.showAudioRoutePicker();

/**
 * For a call on iOS's own call screen, which turns the sound on and off itself. Started before that,
 * the sound of a locked phone stays dead for the whole call.
 */
export const callSound = {
    hold: () => AudioDeviceModule.setEngineAvailability(AudioEngineAvailability.none),
    async given() {
        RTCAudioSession.audioSessionDidActivate();
        await AudioDeviceModule.setEngineAvailability(AudioEngineAvailability.default);
    },
    async taken() {
        RTCAudioSession.audioSessionDidDeactivate();
        await AudioDeviceModule.setEngineAvailability(AudioEngineAvailability.none);
    },
    free: () => AudioDeviceModule.setEngineAvailability(AudioEngineAvailability.default),
};

export const HuddleVideo = ({ picture }: { picture: Picture }) => (
    <VideoTrack
        key={picture.key}
        trackRef={picture.ref}
        mirror={picture.mirrored}
        objectFit={picture.isScreen ? "contain" : "cover"}
        style={{ flex: 1 }}
    />
);

/** One's own picture before the call. `stop` lets the camera go. */
export async function openCamera({
    camera,
    quality,
}: Omit<CallPrefs, "speaker">): Promise<{ picture: Picture; stop: () => void }> {
    try {
        const track = await createLocalVideoTrack({
            ...SENT[quality],
            facingMode: FACING[camera],
        });
        // It is in no room yet, so there is only as much of a reference as is drawn from.
        const ref = { publication: { track } } as unknown as Picture["ref"];
        const picture = { key: "preview", isScreen: false, mirrored: camera === "front", ref };
        // Only one camera at a time has the background: after this one, the call's again.
        const stop = () => {
            track.stop();
            veil();
        };
        return { picture, stop };
    } catch (error) {
        throw new DeviceFailed(troubleOf(error));
    }
}

export function createHuddleRoom(
    events: RoomEvents,
    { camera, quality, speaker }: CallPrefs
): HuddleRoom<Picture> {
    // Before the sound of the call starts: it cannot be changed under it. Headphones come first
    // in both.
    if (speaker) setupIOSAudioManagement(true);
    else setupIOSAudioManagement(false, { recording: AT_THE_EAR, playout: AT_THE_EAR });
    const room = new Room({
        // A picture that nobody looks at is not sent, nor made.
        adaptiveStream: true,
        dynacast: true,
        audioCaptureDefaults: {
            echoCancellation: true,
            autoGainControl: true,
            noiseSuppression: true,
        },
        videoCaptureDefaults: SENT[quality],
    });
    let left = false;
    let blip: ReturnType<typeof setTimeout> | undefined;
    let facing: Facing = FACING[camera];

    const pictureOf = (participant: Participant, source: Track.Source): Picture | null => {
        const publication = participant.getTrackPublication(source);
        if (!publication?.videoTrack || publication.isMuted) return null;
        const isScreen = source === Track.Source.ScreenShare;
        return {
            key: `${participant.identity} ${publication.trackSid}`,
            isScreen,
            mirrored: participant.isLocal && !isScreen && facing === "user",
            ref: { participant, source, publication },
        };
    };
    const changed = () => {
        if (!left) events.onPeople();
    };
    for (const event of [
        RoomEvent.ParticipantConnected,
        RoomEvent.ParticipantDisconnected,
        RoomEvent.ActiveSpeakersChanged,
        RoomEvent.TrackMuted,
        RoomEvent.TrackUnmuted,
        RoomEvent.TrackSubscribed,
        RoomEvent.TrackUnsubscribed,
        RoomEvent.TrackUnpublished,
        RoomEvent.LocalTrackPublished,
        RoomEvent.LocalTrackUnpublished,
    ] as const) {
        room.on(event, changed);
    }
    room.on(RoomEvent.DataReceived, (data, participant, _kind, topic) => {
        if (left || !participant || topic !== TOPIC || data.byteLength > MAX_BYTES) return;
        events.onMessage(participant.identity, new TextDecoder().decode(data));
    });
    room.on(RoomEvent.ParticipantConnected, ({ identity }) => {
        if (!left) events.onArrived(identity);
    });
    room.on(RoomEvent.ParticipantDisconnected, ({ identity }) => {
        if (!left) events.onGone(identity);
    });
    room.on(RoomEvent.SignalReconnecting, () => {
        clearTimeout(blip);
        blip = setTimeout(events.onReconnecting, BLIP_MS);
    });
    room.on(RoomEvent.Reconnecting, () => {
        clearTimeout(blip);
        events.onReconnecting();
    });
    room.on(RoomEvent.Reconnected, () => {
        clearTimeout(blip);
        events.onReconnected();
    });
    room.on(RoomEvent.Disconnected, (reason) => {
        clearTimeout(blip);
        if (!left) events.onClosed(closeReasonOf(reason));
    });

    return {
        connect: (url, token) => room.connect(url, token),
        people: () =>
            [...room.remoteParticipants.values(), room.localParticipant].map((participant) => ({
                id: participant.identity,
                isMe: participant.isLocal,
                speaking: participant.isSpeaking,
                micOn: participant.isMicrophoneEnabled,
                camera: pictureOf(participant, Track.Source.Camera),
                screen: pictureOf(participant, Track.Source.ScreenShare),
            })),
        setMicrophone: (on) => device(room.localParticipant.setMicrophoneEnabled(on)),
        setCamera: (on) =>
            device(
                room.localParticipant.setCameraEnabled(on, on ? { facingMode: facing } : undefined)
            ),
        async turnCamera() {
            const track = room.localParticipant.getTrackPublication(Track.Source.Camera)
                ?.videoTrack as LocalVideoTrack | undefined;
            if (!track) return;
            const other: Facing = facing === "user" ? "environment" : "user";
            await device(track.restartTrack({ ...SENT[quality], facingMode: other }));
            facing = other;
        },
        async setScreen(on) {
            await room.localParticipant.setScreenShareEnabled(on, { audio: false }, MY_SCREEN);
        },
        canSend: () => room.localParticipant.permissions?.canPublishData === true,
        send: (text, to) =>
            room.localParticipant.publishData(new TextEncoder().encode(text), {
                reliable: true,
                topic: TOPIC,
                ...(to && { destinationIdentities: [to] }),
            }),
        leave() {
            left = true;
            clearTimeout(blip);
            void room.disconnect().catch(() => {});
        },
    };
}
