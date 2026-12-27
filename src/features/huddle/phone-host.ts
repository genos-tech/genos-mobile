/**
 * The calls of iOS's own call screen in this app. `src/index.ts` starts it before anything else: iOS
 * may have started the app for a call without a screen, and then nothing else of it runs.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { showToast } from "@/features/safety/toast";
import { session, startSession } from "@/features/session/session";
import { getMessages } from "@/i18n";
import { log } from "@/platform/log";
import { phoneCalls } from "@/platform/phone-calls";
import { refusalOf } from "@shared/huddles";
import { isOpen } from "@shared/session";

import { callOf, loadMedia, openHuddles, setAtTheEar } from "./huddle";
import { goToCall } from "./open-huddle";
import { createPhoneCalls } from "./phone-calls";

async function open() {
    // What clears the device at a sign-out has to be known before the session is read.
    await import("@/app/_layout");
    await startSession({ early: true });
    const { state } = session;
    if (state.status !== "signed-in" || !isOpen(state.account)) return null;
    return callOf(state.account.userId);
}

const media = async () => {
    const { callSound } = await import("@/platform/huddle-room");
    return callSound;
};

const calls = createPhoneCalls({
    phone: phoneCalls,
    open,
    sound: {
        async hold() {
            // The app's own way of loading it: the call takes the same.
            await loadMedia();
            await (await media()).hold();
        },
        given: async () => (await media()).given(),
        taken: async () => (await media()).taken(),
        free: async () => (await media()).free(),
    },
    onDeclined: (huddleId) => openHuddles()?.answered(huddleId),
    onRefused: (error) =>
        showToast({ text: getMessages().huddle.refused[refusalOf(error).code], tone: "problem" }),
    onError: (error) => log.warn("phone_call.failed", { name: (error as Error).name }),
});

export function startPhoneCalls(): void {
    if (!phoneCalls.built) return;
    setAtTheEar(() => calls.answered() !== null);
    calls.start();
}

/** The huddle that rings on the call screen now. */
export const useRingingOnPhone = (): string | null =>
    useSyncExternalStore(calls.subscribe, calls.ringing);

/** Opens the call that was answered there, the first time that the app is in front with it. */
export function useAnsweredOnPhone(inCall: boolean): void {
    const answered = useSyncExternalStore(calls.subscribe, calls.answered);
    const opened = useRef("");
    useEffect(() => {
        if (!answered || !inCall) return;
        const show = () => {
            if (AppState.currentState !== "active" || opened.current === answered) return;
            opened.current = answered;
            goToCall();
        };
        show();
        const subscription = AppState.addEventListener("change", show);
        return () => subscription.remove();
    }, [answered, inCall]);
}
