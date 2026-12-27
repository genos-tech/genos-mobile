/**
 * A call that was answered on iOS's own call screen: joins it, and keeps that screen and the app's
 * call the same. The other calls of the app do not come here.
 *
 * iOS may have started the app for this without a screen, on a locked phone. Then nobody has opened
 * a team yet: `open` waits for the person only.
 */
import type { PhoneCall, phoneCalls, PhoneState } from "@/platform/phone-calls";
import type { Call, HuddleCall } from "@shared/huddle-call";

type Phone = Pick<typeof phoneCalls, "state" | "onChange" | "joined" | "left" | "mute">;

/** The sound of the media library, which iOS gives and takes (`src/platform/huddle-room.tsx`). */
export interface CallSound {
    /** Nothing plays or records until it is given. */
    hold(): Promise<void>;
    given(): Promise<void>;
    taken(): Promise<void>;
    /** As without the call screen. */
    free(): Promise<void>;
}

interface Mine {
    id: string;
    channel: string;
    presses: number;
    /** As the call screen shows it now. */
    muted: boolean;
    /** The microphone as both sides know it. Null while it changes, or the connection does. */
    mic: boolean | null;
    joined: boolean;
    stop: () => void;
}

export function createPhoneCalls({
    phone,
    open,
    sound,
    onDeclined = () => {},
    onRefused = () => {},
    onError = () => {},
}: {
    phone: Phone;
    /** The person's call. Null: nobody is signed in. */
    open: () => Promise<HuddleCall<any> | null>;
    sound: CallSound;
    /** On the call screen: the app's own card need not ask again. */
    onDeclined?: (huddleId: string) => void;
    onRefused?: (error: unknown) => void;
    onError?: (error: unknown) => void;
}) {
    let state: PhoneState = { sound: false };
    let mine: Mine | null = null;
    /** Answered, and handled: also when it failed. */
    let taken = "";
    let running: HuddleCall<any> | null = null;
    const listeners = new Set<() => void>();
    const quietly = (work: Promise<unknown>) => void work.catch(onError);
    let line: Promise<void> = Promise.resolve();
    /** One after the other: each is a step on from the last. */
    const change = (step: () => Promise<void>) => (line = line.then(step).catch(onError));
    /** The media library was told that iOS lets it be heard, and so has to hear the end of that. */
    let given = false;
    const give = () => {
        given = true;
        return change(sound.given);
    };
    /** After the call. iOS takes the sound a moment later than the call screen goes. */
    const free = () => void (given || change(sound.free));

    /** The app's side is over. */
    function letGo(id: string, failed: boolean) {
        if (mine?.id !== id) return;
        mine.stop();
        mine = null;
        free();
        quietly(phone.left(id, failed));
    }

    function follow(call: Call | null) {
        if (!mine) return;
        const { id, channel } = mine;
        if (!call || call.channelId !== channel || call.phase === "moved") return letGo(id, false);
        if (call.phase !== "connected") {
            mine.mic = null;
            return;
        }
        if (!mine.joined) {
            mine.joined = true;
            quietly(phone.joined(id));
        }
        const me = call.people.find((one) => one.isMe);
        if (!me) return;
        const wanted = !mine.muted;
        if (mine.mic === null) {
            // It is on its way, unless iOS said no.
            if (me.micOn !== wanted && call.problem?.device !== "microphone") return;
        }
        if (mine.mic === me.micOn) return;
        const told = mine.mic ?? wanted;
        mine.mic = me.micOn;
        if (told === me.micOn) return;
        mine.muted = !me.micOn;
        quietly(phone.mute(id, mine.muted));
    }

    async function answer({ id, channel, name, chat, muted, presses }: PhoneCall) {
        taken = id;
        const me: Mine = {
            id,
            channel,
            presses,
            muted,
            mic: null,
            joined: false,
            stop: () => {},
        };
        mine = me;
        const still = () => mine === me;
        try {
            const call = await open();
            if (!still()) return;
            if (!call) return letGo(id, true);
            running = call;
            await change(sound.hold);
            if (!still()) return free();
            if (state.sound && !given) await give();
            if (!still()) return;
            const wants = { microphone: !me.muted, camera: false };
            const isIn = await call.enter(channel, chat || name, wants, { onlyJoin: true });
            // Hung up before it was joined.
            if (!still()) return isIn ? call.leave() : undefined;
            if (!isIn) return letGo(id, true);
            me.stop = call.subscribe(() => follow(call.get()));
            follow(call.get());
        } catch (error) {
            if (!still()) return;
            letGo(id, true);
            onRefused(error);
        }
    }

    function heard(next: PhoneState) {
        const before = state;
        state = next;
        const { call } = next;
        if (next.declined && next.declined !== before.declined) onDeclined(next.declined);
        if (mine && next.sound && !given) void give();
        if (!next.sound && given) {
            given = false;
            void change(sound.taken);
            if (!mine) free();
        }
        if (mine && call?.id !== mine.id) {
            // Hung up on the call screen.
            const { channel, joined, stop } = mine;
            mine = null;
            stop();
            free();
            if (joined || running?.get()?.channelId === channel) running?.leave();
        }
        if (call?.stage === "answered" && taken !== call.id) void answer(call);
        if (mine && call && call.presses !== mine.presses) {
            mine.presses = call.presses;
            mine.muted = call.muted;
            mine.mic = null;
            quietly(running?.setMicrophone(!call.muted) ?? Promise.resolve());
        }
        listeners.forEach((listener) => listener());
    }

    return {
        start() {
            let told = false;
            phone.onChange((next) => {
                told = true;
                heard(next);
            });
            // What came before this listened. Older than anything that was heard since.
            quietly(phone.state().then((now) => void (told || heard(now))));
        },
        /** The huddle that rings on the call screen now. The app's own card is left out for it. */
        ringing: () => (state.call?.stage === "rings" ? state.call.huddle : null),
        /** The call that was answered there and runs. */
        answered: () => mine?.id ?? null,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
    };
}
