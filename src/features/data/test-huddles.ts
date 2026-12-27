/**
 * Invented huddles for the pictures of the simulator check, which names a scene in
 * `genosTestHuddle`. Nobody is called and nothing is recorded: the media server is invented too.
 * `scripts/check-bundle.mjs` proves that a bundle without the check does not contain it.
 *
 * - live: a huddle runs in a group, and it can be joined
 * - full: as live, but it takes nobody more
 * - ring, missed: somebody calls, or did
 * - call-2, call-5: in a call with that many people
 * - call-sharing: in a call that sees this phone's screen
 * - call-alone, call-ringing, call-blocked, call-moved: in a call where that happened
 */
import { createElement, Fragment } from "react";
import { Settings } from "react-native";

import { openCall, type startHuddles } from "@/features/huddle/huddle";
import {
    type CloseReason,
    DeviceFailed,
    type HuddleRoom,
    type RoomPerson,
} from "@shared/huddle-call";

import type { SharedThing } from "@shared/huddle-things";
import { HuddleRefused } from "@shared/huddles";

import { forStore, testId } from "./test-names";

type Test = NonNullable<Parameters<typeof startHuddles>[2]>;

const NAMES = forStore([
    "Clara Lind",
    "Ben Okafor",
    "佐藤 美咲",
    "Aleksandra Wiśniewska-Kowalczyk",
    "Daniel Reyes",
]);
const GROUP = "test-chat-4";
const DIRECT = "test-chat-1";
const people = (count: number) =>
    NAMES.slice(0, count).map((name) => ({ id: `test-huddle-${name}`, userId: testId(name) }));

export async function testHuddles(userId: string): Promise<Test> {
    const scene = String(Settings.get("genosTestHuddle"));
    const inCall = scene.startsWith("call-");
    const what = scene.replace("call-", "");
    const others = Number(what)
        ? Number(what) - 1
        : what === "blocked"
          ? 1
          : what === "sharing"
            ? 2
            : 0;
    const calling = what === "ringing" || scene === "ring" || scene === "missed";
    const huddle = {
        huddleId: "test-huddle-1",
        channelId: calling ? DIRECT : GROUP,
        channelKind: calling ? 1 : 2,
        participants:
            scene === "live" || scene === "full"
                ? people(3)
                : calling && !inCall
                  ? people(2).slice(1)
                  : [],
        maxParticipants: 25,
        ageSeconds: scene === "missed" ? 40 : 1,
    };
    let noticeSettings: Record<string, unknown> = { huddle_start: false };
    const joined = { ...huddle, participants: inCall ? people(others) : people(3) };
    const me = { id: "test-huddle-me", userId };

    function createHuddleRoom(events: {
        onPeople: () => void;
        onMessage: (from: string, text: string) => void;
        onClosed: (reason: CloseReason) => void;
    }): HuddleRoom<never> {
        let micOn = false;
        let sharing = what === "sharing";
        /** A hand, and a reaction that is still there when the picture is taken. */
        function signal() {
            events.onMessage(joined.participants[1]!.id, '{"t":"hand","up":true}');
            const react = () =>
                events.onMessage(joined.participants[2]!.id, '{"t":"react","e":"🎉"}');
            react();
            setInterval(react, 3000);
        }
        const person = (id: string, more: Partial<RoomPerson<never>>): RoomPerson<never> => ({
            id,
            isMe: false,
            speaking: false,
            micOn: true,
            camera: null,
            screen: null,
            ...more,
        });
        return {
            connect: async () => {
                if (what === "moved") setTimeout(() => events.onClosed("moved"), 100);
                if (what === "5") setTimeout(signal, 500);
            },
            people: () => [
                ...joined.participants.map(({ id }, at) =>
                    person(id, { speaking: at === 0, micOn: at !== 1 })
                ),
                person(me.id, { isMe: true, micOn, screen: sharing ? ({} as never) : null }),
            ],
            async setMicrophone(on) {
                if (what === "blocked") throw new DeviceFailed("blocked");
                micOn = on;
                events.onPeople();
            },
            setCamera: async () => {
                throw new DeviceFailed("missing");
            },
            turnCamera: async () => {},
            setScreen: async (on) => void (sharing = on),
            canSend: () => true,
            send: async () => {},
            leave: () => {},
        };
    }
    if (inCall) {
        setTimeout(
            () =>
                void openCall()?.enter(
                    huddle.channelId,
                    forStore(calling ? "Ben Okafor" : "Design review"),
                    { microphone: what !== "alone", camera: false }
                ),
            500
        );
    }
    const things: SharedThing[] = [
        { kind: "task", id: 214, projectId: 1, sharedBy: testId(NAMES[1]!) },
        { kind: "note", id: 1, noteType: 1, sharedBy: userId },
        { kind: "note", id: 2, noteType: 3, sharedBy: testId(NAMES[2]!) },
    ];
    return {
        titleOf: async ({ id }) =>
            forStore(
                id === 214 ? "Opening hours of the new kiosks" : id === 1 ? "Visitors note" : null
            ),
        server: {
            live: async () => ({
                huddles: huddle.participants.length ? [huddle] : [],
                missed: [],
                dismissed: [],
                quiet: [],
                rings: [],
            }),
            join: async () => {
                if (scene === "full") throw new HuddleRefused("full");
                return {
                    huddle: joined,
                    participantId: me.id,
                    url: "wss://test-huddle-server",
                    token: "test-huddle-token",
                };
            },
            stay: async () => {},
            dismiss: async () => {},
            ringable: async () => NAMES.slice(others).map(testId),
            ring: async () => {},
            things: async () => (what === "5" ? things : []),
            putOn: async () => {},
            takeOff: async () => {},
        },
        notices: {
            read: async () => ({
                // `genosTestNotices off`: all notifications are turned off.
                master_enabled: Settings.get("genosTestNotices") !== "off",
                enable_chats: true,
                category_settings: noticeSettings,
            }),
            write: async (settings) => void (noticeSettings = settings),
        },
        media: {
            createHuddleRoom,
            openCamera: async () => {
                throw new DeviceFailed("missing");
            },
            chooseSpeaker: async () => {},
            HuddleVideo: () => createElement(Fragment),
        },
        names: new Map([
            ...NAMES.map((name) => [testId(name), name] as const),
            [userId, "Mika Lund"],
        ]),
    };
}
