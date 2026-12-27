/**
 * The one call this phone is in: joins it, keeps up with who is there, mends a lost connection, and
 * ends it. The rules are the web app's (`callController.ts`): only a connection that broke joins
 * again by itself, it goes back to the same huddle and never starts a new one in its place, and a
 * call that another device took over is not taken back without a tap.
 *
 * The media server is behind `HuddleRoom`; `src/platform/huddle-room.ts` is the real one.
 */
import { ApiError } from "./api";
import { type CallReaction, createSignals, type SignalLine } from "./huddle-signals";
import { type SharedThing, type Thing, thingKey } from "./huddle-things";
import {
    type HuddlePerson,
    type Huddles,
    type HuddleServer,
    type JoinAnswer,
    type LiveHuddle,
    readHuddle,
    refusalOf,
    RING_MS,
    type RefusalCode,
} from "./huddles";

declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;
declare const setInterval: (handler: () => void, ms: number) => number;
declare const clearInterval: (id: number | undefined) => void;

export type Device = "microphone" | "camera";
/** `blocked`: iOS does not let the app use it. */
export type Trouble = "blocked" | "missing" | "busy" | "other";

export class DeviceFailed extends Error {
    override name = "DeviceFailed";
    constructor(readonly trouble: Trouble) {
        super(`Device failed: ${trouble}`);
    }
}

/** What a closed connection means for the person. */
export type CloseReason =
    /** Another device joined with this person's place. */
    | "moved"
    /** The server took them out: they left the chat, or were signed out. */
    | "removed"
    | "ended"
    /** Everything else is a connection that broke. */
    | "lost";

export interface RoomPerson<Picture = unknown> {
    /** `HuddlePerson.id`. */
    id: string;
    isMe: boolean;
    speaking: boolean;
    micOn: boolean;
    camera: Picture | null;
    screen: Picture | null;
}

export interface RoomEvents {
    /** Somebody came, left, spoke, or changed their microphone, camera or screen. */
    onPeople: () => void;
    onReconnecting: () => void;
    onReconnected: () => void;
    /** What the app of somebody in the call sent, for `huddle-signals.ts`. */
    onMessage: (from: string, text: string) => void;
    onArrived: (id: string) => void;
    onGone: (id: string) => void;
    /** Not called after `leave()`. */
    onClosed: (reason: CloseReason) => void;
}

export interface HuddleRoom<Picture = unknown> extends SignalLine {
    connect(url: string, token: string): Promise<void>;
    people(): RoomPerson<Picture>[];
    /** Both throw `DeviceFailed`. */
    setMicrophone(on: boolean): Promise<void>;
    setCamera(on: boolean): Promise<void>;
    /** The camera at the other side of the phone. Throws `DeviceFailed`. */
    turnCamera(): Promise<void>;
    /** What the device shows. Not in every app. */
    setScreen?(on: boolean): Promise<void>;
    leave(): void;
}

export interface CallPerson<Picture = unknown> extends RoomPerson<Picture> {
    /** Null until it is known whose place it is. */
    userId: string | null;
    handUp: boolean;
    reaction: CallReaction | null;
}

/**
 * - connecting: until the others can be heard
 * - reconnecting: the media server's own client mends it
 * - lost: that gave up; it is joined again
 * - moved: another device took the call over
 */
export type CallPhase = "connecting" | "connected" | "reconnecting" | "lost" | "moved";

export interface Call<Picture = unknown> {
    channelId: string;
    chatName: string;
    huddleId: string;
    phase: CallPhase;
    /** Kept through a reconnect. */
    joinedAt: number | null;
    /** Lost, and nothing tries again by itself: it takes a tap. */
    retriesStopped: boolean;
    /** Since when nobody else is here. "Stay" starts it again. */
    aloneSince: number | null;
    people: readonly CallPerson<Picture>[];
    problem: { device: Device; trouble: Trouble } | null;
    /** In a direct chat where this person is alone: the other one's devices ring until then. */
    ringingUntil: number | null;
    direct: boolean;
    /** Whom this person rang into the call, and until when. */
    rung: ReadonlyMap<string, number>;
    /** Reactions and a raised hand can be sent. */
    canReact: boolean;
    /** The tasks and notes that people put on the call, newest first. */
    things: readonly SharedThing[];
}

/** Why nobody was rung. */
export type RingProblem = "tooMany" | "failed";

/** Why a call ended that the person did not end. */
export type EndReason = "ended" | "notConnected" | "removed" | "alone" | RefusalCode;

export interface Wants {
    microphone: boolean;
    camera: boolean;
}

/** Alone this long, and the call ends. The server counts the same. */
export const ALONE_ENDS_MS = 10 * 60_000;
/**
 * A break this short may have taken everybody out at once (the media server started again), so the
 * huddle can look empty while all of them come back: it is joined whatever the list says.
 */
const TRUST_BREAK_MS = 60_000;
const RETRY_MS = [0, 2_000, 4_000, 8_000, 15_000];
/** Then it takes a tap: nobody's microphone goes on again long after they put the phone away. */
const GIVE_UP_MS = 5 * 60_000;
const DIRECT = 1;
const BEAT_MS = 5_000;
const ASK_WHO_AGAIN_MS = 3_000;
/** These mend by themselves, so the call is tried again. */
const MENDS: readonly RefusalCode[] = ["unreachable", "unavailable", "tooManyTries", "failed"];

export type HuddleCall<Picture = unknown> = ReturnType<typeof createHuddleCall<Picture>>;

export function createHuddleCall<Picture = unknown>(options: {
    server: Omit<HuddleServer, "dismiss">;
    huddles: Pick<
        Huddles,
        "get" | "subscribe" | "refresh" | "note" | "left" | "isOver" | "answered"
    >;
    userId: string;
    /** Loads the media client the first time. */
    createRoom: (events: RoomEvents) => Promise<HuddleRoom<Picture>>;
    /** The call is over and the person did not end it. */
    onEnd: (reason: EndReason) => void;
    onStayFailed: () => void;
    /** Somebody else in the call raised a hand. Null: it is not known who. */
    onHand?: (userId: string | null) => void;
    now?: () => number;
    onError?: (error: unknown) => void;
}) {
    const { server, huddles, userId, createRoom, onEnd, onStayFailed } = options;
    const { now = Date.now, onError = () => {}, onHand = () => {} } = options;
    let call: Call<Picture> | null = null;
    let line: { room: HuddleRoom<Picture>; owners: Map<string, string> } | null = null;
    /** As the person left them, so that a reconnect brings them back. */
    let wanted: Wants = { microphone: true, camera: false };
    /** Grows when the call changes: what an older connection says is dropped. */
    let turn = 0;
    /** Grows with each tap that joins or leaves. */
    let taps = 0;
    let tries = 0;
    let brokenAt: number | null = null;
    let trustUntil = 0;
    let giveUpAt = 0;
    /** The person asked for the call here, so it may be taken from another device. */
    let wantedHere = false;
    /** The camera is off only because the app is not in front. */
    let front = true;
    let askedWho = 0;
    let beat = 0;
    let clock: number | undefined;
    let retry: number | undefined;
    let alone: number | undefined;
    const listeners = new Set<() => void>();

    function set(next: Call<Picture> | null) {
        call = next;
        listeners.forEach((listener) => listener());
    }
    const patch = (change: Partial<Call<Picture>>) => {
        if (call) set({ ...call, ...change });
    };

    const signals = createSignals({
        onChange: () => showPeople(),
        onHand: (id) => onHand(line?.owners.get(id) ?? null),
        now,
    });

    const learn = (owners: Map<string, string>, people: readonly HuddlePerson[]) =>
        people.forEach((person) => owners.set(person.id, person.userId));

    /** The media server says who is there; genos-api says which person each place belongs to. */
    function showPeople() {
        if (!line || !call) return;
        const { room, owners } = line;
        const inRoom = room.people();
        const known = huddles.get().byChannel.get(call.channelId);
        if (known?.huddleId === call.huddleId) learn(owners, known.participants);
        if (
            inRoom.some((person) => !person.isMe && !owners.has(person.id)) &&
            now() - askedWho > ASK_WHO_AGAIN_MS
        ) {
            askedWho = now();
            void huddles.refresh();
        }
        patch({
            people: inRoom.map((person) => ({
                ...person,
                userId: person.isMe ? userId : (owners.get(person.id) ?? null),
                handUp: person.isMe ? signals.myHand() : signals.handOf(person.id),
                reaction: person.isMe ? signals.myReaction() : signals.reactionOf(person.id),
            })),
            canReact: signals.canSend(),
        });
        watchAlone(inRoom.length < 2);
    }

    function watchAlone(isAlone: boolean) {
        if (!call || call.phase !== "connected") return;
        if (isAlone) {
            if (call.aloneSince === null) countAlone();
            return;
        }
        clearTimeout(alone);
        // Somebody came: the ringing is over, also when they leave again.
        if (call.aloneSince !== null || call.ringingUntil !== null) {
            patch({ aloneSince: null, ringingUntil: null });
        }
    }

    function countAlone(since = now()) {
        clearTimeout(alone);
        patch({ aloneSince: since });
        alone = setTimeout(() => finish("alone"), since + ALONE_ENDS_MS - now());
    }

    function dropLine() {
        clearTimeout(retry);
        clearTimeout(alone);
        line?.room.leave();
        line = null;
        signals.lost();
    }

    /** The app may have been asleep: then the clock stood still too. */
    function startClock() {
        clearInterval(clock);
        beat = now();
        clock = setInterval(() => {
            if (!sleptTooLong()) beat = now();
        }, BEAT_MS);
    }
    function sleptTooLong(): boolean {
        if (!call || call.phase === "moved" || now() - beat < GIVE_UP_MS) return false;
        const since = beat;
        beat = now();
        dropLine();
        lose(since);
        return true;
    }

    /** `why`: said when the person did not end it themselves. */
    function finish(why?: EndReason) {
        const was = call;
        turn += 1;
        dropLine();
        signals.reset();
        clearInterval(clock);
        brokenAt = null;
        set(null);
        if (was && was.phase !== "moved") huddles.left(was.channelId);
        if (was && why) onEnd(why);
    }
    /** Over for everybody. One that never got in says that it could not connect. */
    const finishOver = () => finish(call?.joinedAt === null ? "notConnected" : "ended");

    function isElsewhere() {
        turn += 1;
        dropLine();
        signals.reset();
        clearInterval(clock);
        patch({
            phase: "moved",
            people: [],
            problem: null,
            aloneSince: null,
            ringingUntil: null,
            canReact: false,
        });
    }

    function onClosed(reason: CloseReason) {
        if (!call) return;
        if (reason === "removed") return finish("removed");
        if (reason === "ended") return finishOver();
        if (reason === "moved") return isElsewhere();
        if (sleptTooLong()) return;
        dropLine();
        lose();
    }

    function breakBegan(since: number) {
        if (brokenAt !== null) return;
        brokenAt = since;
        trustUntil = since + TRUST_BREAK_MS;
        giveUpAt = since + GIVE_UP_MS;
    }

    /** The connection is gone: the only end that joins again by itself. */
    function lose(since = now()) {
        if (!call) return;
        turn += 1;
        breakBegan(since);
        patch({
            phase: "lost",
            // Their pictures stopped. The faces stay, so that nothing jumps.
            people: call.people.map((one) => ({
                ...one,
                camera: null,
                screen: null,
                speaking: false,
                // A hand of mine stays up: it is said again once the call is back.
                handUp: one.isMe && one.handUp,
                reaction: null,
            })),
            canReact: false,
            aloneSince: null,
        });
        retryLater();
    }

    function retryLater() {
        const mine = turn;
        clearTimeout(retry);
        const retriesStopped = now() > giveUpAt;
        patch({ retriesStopped });
        if (retriesStopped) return;
        const wait = RETRY_MS[Math.min(tries, RETRY_MS.length - 1)]!;
        tries += 1;
        retry = setTimeout(() => void comeBack(mine), wait);
    }

    /** The huddle this person was in: may it be joined, is it over, or are they in it elsewhere? */
    async function whereIsIt(was: Call<Picture>): Promise<"here" | "over" | "elsewhere"> {
        if (huddles.isOver(was.huddleId)) return "over";
        const answer = (await server.live()) as { huddles?: unknown } | null;
        const list = Array.isArray(answer?.huddles) ? answer.huddles.map(readHuddle) : [];
        const huddle = list.find((one) => one?.huddleId === was.huddleId);
        const isShort = now() < trustUntil;
        if (!huddle) return isShort ? "here" : "over";
        // Early on, the place that the server still shows is the one that just broke.
        const isThere = huddle.participants.some((one) => one.userId === userId);
        return isThere && !isShort && !wantedHere ? "elsewhere" : "here";
    }

    async function comeBack(mine: number) {
        const was = call;
        if (mine !== turn || !was || sleptTooLong()) return;
        try {
            const where = await whereIsIt(was);
            if (mine !== turn) return;
            if (where === "over") return finishOver();
            if (where === "elsewhere") return isElsewhere();
            const answer = await server.join(was.channelId);
            if (mine !== turn) return;
            await open(answer, wanted);
        } catch (error) {
            if (mine !== turn) return;
            const { code } = refusalOf(error);
            if (!MENDS.includes(code)) return finish(code === "ended" ? "ended" : code);
            patch({ phase: "lost" });
            retryLater();
        }
    }

    async function open(answer: JoinAnswer, wants: Wants) {
        dropLine();
        turn += 1;
        const mine = turn;
        wanted = { ...wants };
        startClock();
        patch({ huddleId: answer.huddle.huddleId });
        huddles.note(answer.huddle);
        const lost = (error: unknown) => {
            if (mine !== turn) return;
            onError(error);
            dropLine();
            lose();
        };
        let room: HuddleRoom<Picture>;
        try {
            room = await createRoom({
                onPeople: () => mine === turn && showPeople(),
                onReconnecting: () => {
                    if (mine !== turn || sleptTooLong()) return;
                    clearTimeout(alone);
                    breakBegan(now());
                    // `aloneSince` stays: the server counts on through a break that is mended.
                    patch({ phase: "reconnecting" });
                },
                onReconnected: () => {
                    if (mine !== turn) return;
                    brokenAt = null;
                    patch({ phase: "connected" });
                    signals.connected(room);
                    showPeople();
                    void readThings();
                    if (call?.aloneSince) countAlone(call.aloneSince);
                },
                onClosed: (reason) => mine === turn && onClosed(reason),
                onMessage: (from, text) => mine === turn && signals.received(from, text),
                onArrived: (id) => mine === turn && signals.arrived(id),
                onGone: (id) => mine === turn && signals.gone(id),
            });
        } catch (error) {
            return lost(error);
        }
        // Left while the client was loaded.
        if (mine !== turn) return room.leave();
        const owners = new Map<string, string>();
        learn(owners, answer.huddle.participants);
        line = { room, owners };
        try {
            await room.connect(answer.url, answer.token);
        } catch (error) {
            return lost(error);
        }
        if (mine !== turn) return;
        tries = 0;
        wantedHere = false;
        brokenAt = null;
        patch({ phase: "connected", joinedAt: call?.joinedAt ?? now(), retriesStopped: false });
        signals.connected(room);
        showPeople();
        void readThings();
        if (wanted.microphone) await setDevice("microphone", true);
        // Asked again: it may have been turned off while the microphone started.
        if (wanted.camera && front && mine === turn) await setDevice("camera", true);
    }

    async function withDevice(device: Device, work: (room: HuddleRoom<Picture>) => Promise<void>) {
        const mine = turn;
        if (!line) return;
        let trouble: Trouble | null = null;
        try {
            await work(line.room);
        } catch (error) {
            trouble = error instanceof DeviceFailed ? error.trouble : "other";
            if (!(error instanceof DeviceFailed)) onError(error);
        }
        if (mine !== turn) return;
        if (trouble) wanted[device] = false;
        if (trouble || call?.problem?.device === device) {
            patch({ problem: trouble && { device, trouble } });
        }
        showPeople();
    }
    function setDevice(device: Device, on: boolean) {
        wanted[device] = on;
        return withDevice(device, (room) =>
            device === "microphone" ? room.setMicrophone(on) : room.setCamera(on)
        );
    }

    let askedThings = 0;
    /** The chat's huddle as it was when they were asked for. */
    let thingsOf: LiveHuddle | undefined;
    async function readThings() {
        if (!call || call.phase !== "connected") return;
        const { huddleId, channelId } = call;
        thingsOf = huddles.get().byChannel.get(channelId);
        askedThings += 1;
        const mine = askedThings;
        // A server that has no such list says no: then nothing is on the call.
        const things = await server.things(huddleId).catch(() => null);
        if (things && mine === askedThings && call?.huddleId === huddleId) patch({ things });
    }
    /** Null when it was done. */
    async function changeThings(change: (huddleId: string) => Promise<void>) {
        if (!call) return "failed" as const;
        try {
            await change(call.huddleId);
        } catch (error) {
            onError(error);
            return "failed" as const;
        }
        await readThings();
        return null;
    }

    // A place whose person was not known is named by the list that was asked for.
    const stopHearing = huddles.subscribe(() => {
        // The server says that the huddle changed also when something is put on it.
        if (call && huddles.get().byChannel.get(call.channelId) !== thingsOf) void readThings();
        if (line && call?.people.some((person) => person.userId === null)) showPeople();
    });

    return {
        get: () => call,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        /**
         * Into the chat's huddle, or a new one. A call in another chat ends when this one starts.
         * `onlyJoin`: not a new one when it ended meanwhile. Throws `HuddleRefused`. False when
         * something else was tapped meanwhile.
         */
        async enter(
            channelId: string,
            chatName: string,
            wants: Wants,
            { onlyJoin = false } = {}
        ): Promise<boolean> {
            taps += 1;
            const mine = taps;
            let answer: JoinAnswer;
            try {
                answer = await server.join(channelId).catch((error: unknown) => {
                    const refusal = refusalOf(error);
                    // It ended between the tap and the answer: asked again, a new one starts.
                    if (refusal.code === "ended" && !onlyJoin) return server.join(channelId);
                    throw refusal;
                });
            } catch (error) {
                if (mine !== taps) return false;
                void huddles.refresh();
                throw refusalOf(error);
            }
            if (mine !== taps) return false;
            if (call) finish();
            tries = 0;
            brokenAt = null;
            huddles.answered(answer.huddle.huddleId);
            // Nobody is in it, so this person is calling: in a direct chat the other one rings.
            const direct = answer.huddle.channelKind === DIRECT;
            const calls = direct && !answer.huddle.participants.length;
            set({
                channelId,
                chatName,
                huddleId: answer.huddle.huddleId,
                phase: "connecting",
                joinedAt: null,
                retriesStopped: false,
                aloneSince: null,
                people: [],
                problem: null,
                ringingUntil: calls ? now() + RING_MS : null,
                direct,
                rung: new Map(),
                canReact: false,
                things: [],
            });
            void open(answer, wants).catch(onError);
            return true;
        },
        /** Out of the call, and of the one that was just asked for. */
        leave() {
            taps += 1;
            finish();
        },
        /** The same huddle once more: after a lost connection, or from the other device to here. */
        rejoin() {
            if (!call || line) return;
            wantedHere = true;
            turn += 1;
            tries = 1;
            brokenAt ??= now();
            giveUpAt = now() + GIVE_UP_MS;
            // From another device it is there for sure, or it is over.
            if (call.phase === "moved") trustUntil = 0;
            startClock();
            patch({ phase: "connecting", retriesStopped: false });
            void comeBack(turn);
        },
        /** Alone, and wants to wait on. When the server does not take it, the old count goes on. */
        async stay() {
            const before = call?.aloneSince;
            if (!call || !before) return;
            const { huddleId } = call;
            const since = now();
            countAlone(since);
            try {
                await server.stay(huddleId);
            } catch (error) {
                onError(error);
                if (call?.huddleId !== huddleId || call.aloneSince !== since) return;
                countAlone(before);
                onStayFailed();
            }
        },
        /** Who of the chat is not in the call and can be rung into it. */
        ringable: (): Promise<string[]> =>
            call ? server.ringable(call.huddleId) : Promise.resolve([]),
        /**
         * Rings one member of the chat into the call. What that person switched off is not told, so
         * null (no problem) does not mean that something rang.
         */
        async ring(target: string): Promise<RingProblem | null> {
            if (!call) return null;
            const { huddleId } = call;
            const until = now() + RING_MS;
            const note = (change: (rung: Map<string, number>) => void) => {
                if (call?.huddleId !== huddleId) return;
                const rung = new Map(call.rung);
                change(rung);
                patch({ rung });
            };
            note((rung) => rung.set(target, until));
            try {
                await server.ring(huddleId, target);
            } catch (error) {
                onError(error);
                note((rung) => rung.get(target) === until && rung.delete(target));
                return error instanceof ApiError && error.status === 429 ? "tooMany" : "failed";
            }
            if (call?.huddleId === huddleId && call.direct && call.aloneSince !== null) {
                patch({ ringingUntil: until });
            }
            return null;
        },
        putOn: (thing: Thing) => changeThings((id) => server.putOn(id, thing)),
        async takeOff(thing: Thing) {
            const key = thingKey(thing);
            const before = call;
            // It goes at once, and is back when the server says no.
            askedThings += 1;
            patch({ things: before?.things.filter((one) => thingKey(one) !== key) });
            const problem = await changeThings((id) => server.takeOff(id, thing));
            if (problem && before && call?.huddleId === before.huddleId) {
                patch({ things: before.things });
                void readThings();
            }
            return problem;
        },
        react: signals.react,
        raiseHand: signals.raiseHand,
        toggle(device: Device): Promise<void> {
            const me = call?.people.find((person) => person.isMe);
            if (!me) return Promise.resolve();
            return setDevice(device, device === "microphone" ? !me.micOn : !me.camera);
        },
        /** As the phone's own call screen has it. Also before anybody can be heard. */
        async setMicrophone(on: boolean): Promise<void> {
            if (call && call.phase !== "connecting") return setDevice("microphone", on);
            wanted.microphone = on;
        },
        turnCamera: () => withDevice("camera", (room) => room.turnCamera()),
        /** Not taken up again after a lost connection: a screen is only shown when it was asked for. */
        async shareScreen(on: boolean): Promise<void> {
            const mine = turn;
            await line?.room.setScreen?.(on);
            if (mine === turn) showPeople();
        },
        /** The app came to the front, or went away. iOS gives no camera to one that is not. */
        async setFront(isFront: boolean) {
            if (front === isFront) return;
            front = isFront;
            if (!call || sleptTooLong() || !line || !wanted.camera) return;
            await withDevice("camera", (room) => room.setCamera(isFront));
        },
        stop() {
            taps += 1;
            finish();
            stopHearing();
            listeners.clear();
        },
    };
}
