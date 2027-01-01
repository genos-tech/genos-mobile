import { useEffect, useRef, useState } from "react";
import { Alert } from "react-native";

import { useDataState } from "@/features/data/data";
import { useSessionState } from "@/features/session/session";
import { getMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { log } from "@/platform/log";
import { announce } from "@/platform/screen-reader";
import { ApiError } from "@shared/api";
import { noRoomOf } from "@shared/no-room";

import { usePerson } from "./use-people";

/** What is known of oneself, and the way to change it. */
export function useMyProfile() {
    const session = useSessionState();
    const data = useDataState();
    const account = session.status === "signed-in" ? session.account : null;
    const { person } = usePerson(account?.userId ?? "");
    return {
        account,
        person,
        profile: data.status === "ready" ? data.data.myProfile : null,
    };
}

/** Saves once at a time. Says what went wrong, also when the screen is gone by then. */
export function useSaving(words: {
    title: string;
    offline: string;
    failed: string;
    /** Where one may lose the right to it. */
    forbidden?: string;
}) {
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const running = useRef(false);
    const here = useRef(true);
    useEffect(() => {
        here.current = true;
        return () => {
            here.current = false;
        };
    }, []);
    const say = (text: string) => {
        haptics.error();
        announce(text);
        if (here.current) setProblem(text);
        else Alert.alert(words.title, text);
    };
    const run = async (
        work: () => Promise<void>,
        onDone: () => void,
        /** What else can be wrong with it. */
        reason: (error: unknown) => string | null = () => null
    ) => {
        if (running.current) return;
        running.current = true;
        setBusy(true);
        setProblem(null);
        try {
            await work();
            if (here.current) onDone();
        } catch (error) {
            log.warn("profile.not_saved", { name: (error as Error).name });
            const kind = error instanceof ApiError ? error.kind : null;
            const room = noRoomOf(error);
            say(
                reason(error) ??
                    (room ? getMessages().file.noRoom[room] : null) ??
                    (kind === "offline"
                        ? words.offline
                        : kind === "forbidden"
                          ? (words.forbidden ?? words.failed)
                          : words.failed)
            );
        } finally {
            running.current = false;
            if (here.current) setBusy(false);
        }
    };
    return { busy, problem, say, clear: () => setProblem(null), run };
}
