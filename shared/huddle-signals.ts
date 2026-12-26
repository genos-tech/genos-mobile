/**
 * Reactions and raised hands of a call. They go as short messages from phone to browser between the
 * people in it, in the web app's own form (`callSignals.ts`), and are kept only while the call runs.
 */
declare const setTimeout: (handler: () => void, ms: number) => number;
declare const clearTimeout: (id: number | undefined) => void;

/** The web's, in its order. Another one is not shown there. */
export const CALL_REACTIONS = ["👍", "👏", "🎉", "😂", "❤️", "🤔"] as const;
export type CallReaction = (typeof CALL_REACTIONS)[number];

/** How long a reaction stands on a face. */
export const REACTION_MS = 4000;
/** One answer to the same person's question in this time. */
const ANSWER_EVERY_MS = 1000;

/**
 * What is said right after joining comes before the others have been told who joined, and is dropped
 * there: it was more than two seconds on a server of our own. So it is said again.
 */
const SAY_AGAIN_MS = [2000, 5000];

/** The part of the media room that this needs. */
export interface SignalLine {
    /** Whether the server lets this call send them. */
    canSend: () => boolean;
    /** To everybody in the call, or to the one named. */
    send: (text: string, to?: string) => Promise<void>;
}

type Message = { t: "react"; e: CallReaction } | { t: "hand"; up: boolean } | { t: "ask" };

export type Signals = ReturnType<typeof createSignals>;

export function createSignals({
    onChange,
    onHand,
    now = Date.now,
}: {
    onChange: () => void;
    /** Somebody else raised a hand: their place in the call. */
    onHand: (id: string) => void;
    now?: () => number;
}) {
    let line: SignalLine | null = null;
    let myHand = false;
    let mine: CallReaction | null = null;
    let myTimer: number | undefined;
    const hands = new Set<string>();
    const reactions = new Map<string, { emoji: CallReaction; timer: number }>();
    const answered = new Map<string, number>();
    /** Whose hand was told: a break in the connection does not raise it anew. */
    const told = new Set<string>();
    let again: number[] = [];

    function send(message: Message, to?: string) {
        if (!line?.canSend()) return;
        // One that did not go out is not worth a word to the person.
        void line.send(JSON.stringify(message), to).catch(() => {});
    }
    function hand(id: string, up: boolean) {
        if (hands.has(id) === up) return;
        if (up) hands.add(id);
        else hands.delete(id);
        onChange();
        if (!up) told.delete(id);
        else if (!told.has(id)) {
            told.add(id);
            onHand(id);
        }
    }
    function unshow(id: string) {
        clearTimeout(reactions.get(id)?.timer);
        if (reactions.delete(id)) onChange();
    }
    function show(id: string, emoji: CallReaction) {
        clearTimeout(reactions.get(id)?.timer);
        reactions.set(id, { emoji, timer: setTimeout(() => unshow(id), REACTION_MS) });
        onChange();
    }
    function showMine(emoji: CallReaction | null) {
        clearTimeout(myTimer);
        mine = emoji;
        if (emoji) myTimer = setTimeout(() => showMine(null), REACTION_MS);
        onChange();
    }
    /** What the others said is no longer known. */
    function forget() {
        line = null;
        again.forEach(clearTimeout);
        clearTimeout(myTimer);
        mine = null;
        reactions.forEach(({ timer }) => clearTimeout(timer));
        reactions.clear();
        hands.clear();
        answered.clear();
    }

    return {
        canSend: () => !!line?.canSend(),
        myHand: () => myHand,
        myReaction: () => mine,
        handOf: (id: string) => hands.has(id),
        reactionOf: (id: string): CallReaction | null => reactions.get(id)?.emoji ?? null,

        /** In the call, at first or again: who has a hand up, and here is mine. */
        connected(next: SignalLine) {
            line = next;
            again.forEach(clearTimeout);
            // Somebody may have lowered it meanwhile.
            hands.clear();
            const say = () => {
                send({ t: "ask" });
                if (myHand) send({ t: "hand", up: true });
            };
            say();
            again = SAY_AGAIN_MS.map((ms) => setTimeout(say, ms));
        },
        arrived(id: string) {
            if (myHand) send({ t: "hand", up: true }, id);
        },
        gone(id: string) {
            hand(id, false);
            told.delete(id);
            unshow(id);
            answered.delete(id);
        },
        /** From somebody in the call. Anything that is not exactly one of ours is dropped. */
        received(from: string, text: string) {
            let message: Record<string, unknown> | null;
            try {
                message = JSON.parse(text) as Record<string, unknown> | null;
            } catch {
                return;
            }
            if (message?.t === "react" && CALL_REACTIONS.includes(message.e as CallReaction)) {
                show(from, message.e as CallReaction);
            } else if (message?.t === "hand" && typeof message.up === "boolean") {
                hand(from, message.up);
            } else if (message?.t === "ask" && myHand) {
                if (now() - (answered.get(from) ?? -Infinity) < ANSWER_EVERY_MS) return;
                answered.set(from, now());
                send({ t: "hand", up: true }, from);
            }
        },
        react(emoji: CallReaction) {
            if (!line?.canSend()) return;
            send({ t: "react", e: emoji });
            showMine(emoji);
        },
        raiseHand(up: boolean) {
            if (!line?.canSend()) return;
            myHand = up;
            send({ t: "hand", up });
            onChange();
        },
        /** The connection is gone. My hand stays up, and is said again when I am back. */
        lost: forget,
        /** The call is over here. */
        reset() {
            forget();
            told.clear();
            myHand = false;
        },
    };
}
