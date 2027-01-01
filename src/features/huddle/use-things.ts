/** The tasks and notes on the call: their titles, and putting one on it or taking it off. */
import { useEffect, useState } from "react";

import { useChat } from "@/features/chats/use-chats";
import { showToast } from "@/features/safety/toast";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { working } from "@/features/working/working";
import { type Thing, thingKey } from "@shared/huddle-things";

import { openCall, titleOf, useCall } from "./huddle";

/**
 * Whether the team that is open is the call's. Only then can its chat, and what is on the call, be
 * opened from here.
 */
export function useCallIsHere(): boolean {
    const call = useCall();
    return useChat(call?.channelId ?? "") !== null;
}

/** `closed`: this person cannot open it, or it is gone. */
export type ThingTitle =
    | { state: "loading" | "closed" | "failed" }
    | { state: "ready"; title: string };

export function useThingTitle(thing: Thing) {
    const session = useSessionState();
    const teamId = session.status === "signed-in" ? session.account.teamId : null;
    const key = `${teamId} ${thingKey(thing)}`;
    const [read, setRead] = useState<{ key: string; title: ThingTitle } | null>(null);
    const [tries, setTries] = useState(0);
    useEffect(() => {
        if (teamId === null) return;
        let over = false;
        const done = (title: ThingTitle) => void (over || setRead({ key, title }));
        titleOf(thing, teamId).then(
            (title) => done(title === null ? { state: "closed" } : { state: "ready", title }),
            () => done({ state: "failed" })
        );
        return () => {
            over = true;
        };
        // The key names what is read: the object is a new one with each answer of the server.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, tries]);
    return {
        title: read?.key === key ? read.title : ({ state: "loading" } as ThingTitle),
        again: () => {
            setRead(null);
            setTries((n) => n + 1);
        },
    };
}

export interface OnCall {
    title: string;
    icon: "rectangle.stack.badge.plus" | "rectangle.stack.badge.minus";
    run: () => void;
}

/** For the bar of a task or a note: puts it on the call or takes it off. Null without a call. */
export function useOnCall(thing: Thing | null): OnCall | null {
    const t = useMessages().huddle.things;
    const call = useCall();
    const here = useCallIsHere();
    if (!thing || !Number.isSafeInteger(thing.id) || !call || call.phase !== "connected" || !here)
        return null;
    const on = call.things.some((one) => thingKey(one) === thingKey(thing));
    const run = async () => {
        haptics.selection();
        const failed = await working(on ? "removing" : "adding", async () =>
            on ? openCall()?.takeOff(thing) : openCall()?.putOn(thing)
        );
        if (failed) haptics.error();
        showToast(
            failed
                ? { text: t.failed, tone: "problem" }
                : { text: on ? t.takenOff : t.putDone, tone: "done" }
        );
    };
    return {
        title: on ? t.takeOff : t.put,
        icon: on ? "rectangle.stack.badge.minus" : "rectangle.stack.badge.plus",
        run: () => void run(),
    };
}
