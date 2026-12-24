import { useCallback, useEffect, useSyncExternalStore } from "react";
import { AccessibilityInfo, Alert } from "react-native";

import { useDataState } from "@/features/data/data";
import { openAddress } from "@/features/links/open-address";
import { type Messages, useMessages } from "@/i18n";
import { log } from "@/platform/log";
import { share, view } from "@/platform/viewer";
import { shownName } from "@shared/file-kind";
import type { FileProblem, Files, FileState } from "@shared/files";
import type { Attachment } from "@shared/messages";
import type { Outgoing } from "@shared/outgoing";
import { openable } from "@shared/safe-link";

const never = () => () => {};
const NONE: FileState = { status: "none" };

export function useFiles(): Files | null {
    const state = useDataState();
    return state.status === "ready" ? state.data.files : null;
}

export function useOutgoing(): Outgoing | null {
    const state = useDataState();
    return state.status === "ready" ? state.data.outgoing : null;
}

/** How much of a waiting message is on the server, from 0 to 100, or null while nothing is sent. */
export function useSending(files: Attachment[]): number | null {
    const outgoing = useOutgoing();
    return useSyncExternalStore(outgoing?.subscribe ?? never, () => {
        const done = outgoing?.progress(files) ?? null;
        return done === null ? null : Math.floor(done * 100);
    });
}

/**
 * What a file of a message is doing. A picture (`wanted`) loads while it is on the screen; `small`
 * when it is drawn small.
 */
export function useFile(address: string, name: string, wanted: boolean, small = false) {
    const files = useFiles();
    const state = useSyncExternalStore(files?.subscribe ?? never, () =>
        files ? files.state(address, small) : NONE
    );
    const missing = wanted && state.status === "none";
    useEffect(() => {
        if (missing) void files?.load(address, name, true, small);
    }, [files, address, name, small, missing]);
    useEffect(() => () => files?.leave(address, small), [files, address, small]);
    return state;
}

export const problemText = (problem: FileProblem, t: Messages): string =>
    ({
        offline: t.file.offline,
        gone: t.file.gone,
        "too-large": t.file.tooLarge,
        failed: t.file.failed,
    })[problem];

/** Only the last one that was tapped opens: a slow one must not come up over something else. */
let last = 0;

/** The person went on to another screen: what is still loading does not open over it. */
export const stopOpening = () => void (last += 1);

/**
 * Opens a file of a message in the system's viewer, or hands it on when there is nothing that may
 * show it. An address elsewhere opens in the browser.
 */
export function useOpenFile() {
    const files = useFiles();
    const outgoing = useOutgoing();
    const t = useMessages();
    return useCallback(
        async (address: string, name: string) => {
            const mine = ++last;
            const waiting = outgoing?.lend(address);
            if (!waiting && !files?.source(address)) return openAddress(address);
            const file = waiting ?? (await files!.load(address, name));
            if (mine !== last) return;
            if (!file) {
                const state = files!.state(address);
                if (state.status === "failed") {
                    AccessibilityInfo.announceForAccessibility(problemText(state.problem, t));
                }
                return;
            }
            try {
                const title =
                    shownName(name) || t.chats.row.media[file.picture ? "image" : "file"];
                if (!file.viewable || !(await view(file.uri, title))) await share(file.uri);
            } catch (error) {
                log.warn("file.open_failed", { name: (error as Error).name });
                Alert.alert(t.file.notOpened.title, t.file.notOpened.body);
            }
        },
        [files, outgoing, t]
    );
}

/** Whether a tap on it does anything. */
export const canOpen = (address: string, files: Files | null, outgoing: Outgoing | null) =>
    !!outgoing?.here(address) || !!files?.source(address) || !!openable(address);
