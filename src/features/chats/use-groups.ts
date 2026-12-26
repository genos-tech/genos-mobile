/** The groups one is not in: reading them, and joining or asking for one. */
import { useEffect, useRef, useState } from "react";
import { Alert } from "react-native";

import { retryData, useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { ApiError } from "@shared/api";
import type { FoundGroup } from "@shared/find-groups";
import { format } from "@shared/format";

/** The groups, or null when they could not be read; undefined while on their way. */
export function useFoundGroups() {
    const state = useDataState();
    const finder = state.status === "ready" ? state.data.groupFinder : null;
    const [attempt, setAttempt] = useState(0);
    const [answer, setAnswer] = useState<{ attempt: number; groups: FoundGroup[] | null }>();
    useEffect(() => {
        if (!finder) return;
        let gone = false;
        const got = (groups: FoundGroup[] | null) => {
            if (!gone) setAnswer({ attempt, groups });
        };
        finder.groups().then(got, () => got(null));
        return () => {
            gone = true;
        };
    }, [finder, attempt]);

    const failed = state.status === "failed" || (state.status === "ready" && !finder);
    return {
        groups: failed ? null : answer?.attempt === attempt ? answer.groups : undefined,
        retry() {
            if (state.status === "failed") retryData();
            else setAttempt((n) => n + 1);
        },
    };
}

/** `onJoined`: the chat is in the list, or will be. */
export function useJoining(onJoined: (id: string) => void) {
    const t = useMessages();
    const words = t.findGroups;
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const [busy, setBusy] = useState<string | null>(null);
    const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
    const working = useRef(false);
    const here = useRef(true);
    useEffect(() => {
        here.current = true;
        return () => {
            here.current = false;
        };
    }, []);

    const reason = (error: unknown) => {
        const said = t.newChat.failed;
        const failure = error instanceof ApiError ? error : null;
        if (failure?.kind === "offline" && failure.unsent) return said.offline;
        if (failure && ["rejected", "forbidden", "not-found"].includes(failure.kind)) {
            return said.refused;
        }
        // Both can be done again: neither makes a second one.
        return said.server;
    };

    async function run(group: FoundGroup) {
        const finder = data?.groupFinder;
        if (!finder || working.current) return;
        working.current = true;
        setBusy(group.id);
        try {
            if (group.isPrivate) {
                await finder.ask(group);
                if (!here.current) return;
                haptics.success();
                announce(words.sent);
                setSent((before) => new Set(before).add(group.id));
            } else {
                await finder.join(group.id);
                await data.chats.started(group.id);
                // Not over another screen, when this one was closed meanwhile.
                if (here.current) onJoined(group.id);
            }
        } catch (error) {
            if (!here.current) return;
            const { title, askTitle } = words.failed;
            Alert.alert(group.isPrivate ? askTitle : title, reason(error));
        } finally {
            working.current = false;
            if (here.current) setBusy(null);
        }
    }

    return {
        /** The group that is being joined or asked for. */
        busy,
        isAsked: (id: string) => sent.has(id) || !!data?.groupFinder?.asked.has(id),
        enter(group: FoundGroup) {
            if (!group.isPrivate) return void run(group);
            const { title, body, cancel } = words.confirm;
            Alert.alert(format(title, { name: group.name }), body, [
                { text: cancel, style: "cancel" },
                { text: words.ask, onPress: () => void run(group) },
            ]);
        },
    };
}
