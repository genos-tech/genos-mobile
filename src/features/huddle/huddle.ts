/**
 * The person's huddles and the one call this phone is in. They belong to the person and not to the
 * team that is open: a call goes on while another team opens, and ends with the sign-out.
 *
 * `data.ts` hands on the live events. The media library is loaded at the first call, not before.
 */
import { useMemo, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { showToast } from "@/features/safety/toast";
import { api } from "@/features/session/session";
import { getMessages } from "@/i18n";
import { deviceId } from "@/platform/device-id";
import { haptics } from "@/platform/haptics";
import type { Picture } from "@/platform/huddle-room";
import { log } from "@/platform/log";
import { announce } from "@/platform/screen-reader";
import { servers } from "@/platform/servers";
import { format } from "@shared/format";
import {
    type Call,
    createHuddleCall,
    type EndReason,
    type HuddleCall,
    type Wants,
} from "@shared/huddle-call";
import {
    createHuddleNotices,
    createNoticeServer,
    type HuddleNotices,
    type Notices,
    type NoticeServer,
} from "@shared/huddle-notices";
import { type Thing, titleOfThing } from "@shared/huddle-things";
import {
    createHuddles,
    createHuddleServer,
    type Huddles,
    type HuddleServer,
    type HuddlesState,
    type LiveHuddle,
} from "@shared/huddles";

import { huddlePrefs } from "./prefs";

export type { Picture };
type Media = Pick<
    typeof import("@/platform/huddle-room"),
    "createHuddleRoom" | "openCamera" | "chooseSpeaker" | "HuddleVideo"
>;

type TitleOf = (thing: Thing, teamId: string) => Promise<string | null>;

/** Only in a build with the simulator check, and in tests: invented people, no server. */
interface Invented {
    titleOf?: TitleOf;
    server: HuddleServer;
    notices: NoticeServer;
    media: Media;
    names: Map<string, string>;
}

interface Parts {
    titleOf: TitleOf;
    userId: string;
    huddles: Huddles;
    call: HuddleCall<Picture>;
    notices: HuddleNotices;
}

const onError = (error: unknown) => log.warn("huddle.failed", { name: (error as Error).name });

let parts: Parts | null = null;
let media: Media | null = null;
const listeners = new Set<() => void>();
const NOTHING: HuddlesState = { on: false, byChannel: new Map(), rings: [] };

export async function loadMedia(): Promise<Media> {
    media ??= await import("@/platform/huddle-room");
    return media;
}
/** What was loaded with the first picture. Null before there was one. */
export const loadedMedia = (): Media | null => media;

const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};

function onEnd(reason: EndReason) {
    const t = getMessages().huddle;
    const text =
        reason === "ended" ||
        reason === "alone" ||
        reason === "removed" ||
        reason === "notConnected"
            ? t.over[reason]
            : t.refused[reason];
    if (reason !== "ended") haptics.error();
    showToast({ text, tone: reason === "ended" || reason === "alone" ? "done" : "problem" });
}

/** What the open team knows of people. Another one takes its place when the team changes. */
interface Team {
    blocked: () => ReadonlySet<string>;
    name: (userId: string) => string | undefined;
}
let team: Team | null = null;
/** The one that was open when the call began: it knows who else is in the call's chat. */
let teamOfCall: Team | null = null;
/** Who was in a call, or rang, may not be in the team that opened meanwhile. */
const names = new Map<string, string>();

export function nameOf(userId: string | null): string | null {
    if (!userId) return null;
    const name = team?.name(userId) || teamOfCall?.name(userId);
    if (name) names.set(userId, name);
    return name || (names.get(userId) ?? null);
}

/** Said wherever the person is in the app, for who does not see it. */
function onHand(userId: string | null) {
    const t = getMessages().huddle;
    announce(format(t.signals.raised, { name: nameOf(userId) ?? t.people.someone }));
}

/** For the person who is signed in, at each team that opens. A call of theirs goes on. */
export function startHuddles(userId: string, now: Team, test?: Invented): void {
    if (parts?.userId === userId) {
        if (parts.call.get()) teamOfCall ??= team;
        team = now;
        return;
    }
    stopHuddles();
    team = now;
    if (test) {
        media = test.media;
        test.names.forEach((name, id) => names.set(id, name));
    }
    const server =
        test?.server ?? (api && servers.live ? createHuddleServer(api, deviceId) : null);
    if (!server) return;
    const blocked = () => team?.blocked() ?? new Set<string>();
    const huddles = createHuddles({ server, userId, blocked, onError });
    const call = createHuddleCall<Picture>({
        server,
        huddles,
        userId,
        createRoom: async (events) => {
            const prefs = huddlePrefs();
            const speaker = prefs.speaker && !isAtTheEar();
            return (await loadMedia()).createHuddleRoom(events, { ...prefs, speaker });
        },
        onEnd,
        onStayFailed: () =>
            showToast({ text: getMessages().huddle.messages.stayFailed, tone: "problem" }),
        onHand,
        onError,
    });
    huddles.subscribe(tell);
    call.subscribe(() => {
        if (!call.get()) teamOfCall = null;
        tell();
    });
    const titleOf: TitleOf =
        test?.titleOf ?? (async (thing, teamId) => titleOfThing(api!, { teamId, userId }, thing));
    const notices = createHuddleNotices(test?.notices ?? (api && createNoticeServer(api)));
    parts = { userId, huddles, call, titleOf, notices };
    tell();
}

/** Without a team: iOS started the app for a call, and nothing of it is on the screen. */
const NO_TEAM: Team = { blocked: () => new Set(), name: () => undefined };
export function callOf(userId: string): HuddleCall<Picture> | null {
    if (parts?.userId !== userId) startHuddles(userId, NO_TEAM);
    return parts?.call ?? null;
}
/** Set by `phone-host.ts`: a call answered as a phone call starts at the ear, as those do. */
let isAtTheEar = () => false;
export const setAtTheEar = (when: () => boolean): void => void (isAtTheEar = when);

/** Hangs up too: at a sign-out. */
export function stopHuddles(): void {
    const was = parts;
    parts = null;
    team = null;
    teamOfCall = null;
    names.clear();
    was?.call.stop();
    was?.huddles.stop();
    tell();
}
export const refreshHuddles = (): void => void parts?.huddles.refresh();
/** Whether people are in a call of this chat now. */
export const isLive = (channelId: string): boolean =>
    !!parts?.huddles.get().byChannel.get(channelId)?.participants.length;
export const onHuddleEvent = (name: string, payload: unknown): void =>
    parts?.huddles.onEvent(name, payload);
/** By a notification: the live connection may have missed it. */
export const heardOfCall = refreshHuddles;

/** Once no call is left, or at once. A call goes on while the app is not in front. */
export function afterCall(run: () => void): void {
    if (!parts?.call.get()) return run();
    const stop = subscribe(() => {
        if (parts?.call.get()) return;
        stop();
        run();
    });
}

AppState.addEventListener("change", (state) => {
    // "inactive" is the app under a system alert or the control centre: still in front.
    if (state !== "inactive") void parts?.call.setFront(state === "active").catch(onError);
});

/** Null: this person cannot open it, or it is gone. */
export const titleOf: TitleOf = async (thing, teamId) =>
    parts ? parts.titleOf(thing, teamId) : null;

export const openCall = (): HuddleCall<Picture> | null => parts?.call ?? null;
export const openHuddles = (): Huddles | null => parts?.huddles ?? null;

/** What the person's settings start a huddle with. */
export function wantsBefore(): Wants {
    const { joinMicrophone, joinCamera } = huddlePrefs();
    return { microphone: joinMicrophone, camera: joinCamera };
}

const NO_NOTICES = { get: () => null, subscribe: () => () => {} };
/** Whether they are told of huddles. Null: not known yet. */
export const useNotices = (): Notices | null => {
    const notices = useSyncExternalStore(subscribe, () => parts?.notices) ?? NO_NOTICES;
    return useSyncExternalStore(notices.subscribe, notices.get);
};
export const openNotices = (): HuddleNotices | null => parts?.notices ?? null;
/** The notification settings, which the list of chats asks for with each connection. */
export const heardOfNotices = (answer: unknown): void => void parts?.notices.heard(answer);

export const useCall = (): Call<Picture> | null =>
    useSyncExternalStore(subscribe, () => parts?.call.get() ?? null);

/** One value of the list. The component is drawn again only when that value changes. */
const useHuddles = <T>(select: (state: HuddlesState) => T): T =>
    useSyncExternalStore(subscribe, () => select(parts?.huddles.get() ?? NOTHING));

/** Whether there are huddles at all. Without them nothing of this is shown. */
export const useHuddlesOn = (): boolean => useHuddles((state) => state.on);
export const useLiveHuddle = (channelId: string): LiveHuddle | null =>
    useHuddles((state) => state.byChannel.get(channelId) ?? null);
export const useRings = () => useHuddles((state) => state.rings);

/** How many people are in the huddle of each chat. */
export function useHuddleSizes(): ReadonlyMap<string, number> {
    const byChannel = useHuddles((state) => state.byChannel);
    return useMemo(
        () => new Map([...byChannel].map(([id, { participants }]) => [id, participants.length])),
        [byChannel]
    );
}
