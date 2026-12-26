import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import { useIsOffline } from "@/features/chats/use-chats";
import { useTell } from "@/features/flags/use-flags";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { type AppDrafts, draftForField, draftLines, type FieldDraft } from "@shared/app-drafts";

const never = () => () => {};

/** The draft of one field, as its card shows it. */
export interface AppDraftField extends FieldDraft {
    /** All of it, to be read. */
    lines: string;
    /** What comes into the field, and whether that is all of it. */
    text: string;
    whole: boolean;
    use: () => void;
    /** The field is empty again. */
    release: () => void;
    discard: () => void;
    undo: () => void;
}

/** `field`: the chat, or the message a thread is about. */
export function useAppDraft(drafts: AppDrafts | undefined, field: string): AppDraftField | null {
    const t = useMessages();
    const refs = t.chats.row.refs;
    const tell = useTell();
    const offline = useIsOffline();
    const found = useSyncExternalStore(
        drafts?.subscribe ?? never,
        () => drafts?.get().get(field) ?? null
    );
    // Nothing tells the app about a new one: it asks when a field opens.
    useEffect(() => void drafts?.refresh(), [drafts, field]);
    const body = found?.draft.body;
    const words = useMemo(
        () => body && { lines: draftLines(body, refs), ...draftForField(body, refs) },
        [body, refs]
    );
    const use = useCallback(() => {
        haptics.selection();
        drafts?.use(field);
        announce(t.chat.appDraft.inField);
    }, [drafts, field, t]);
    const discard = useCallback(() => {
        if (offline) return tell("offline");
        haptics.selection();
        drafts?.discard(field);
        announce(t.chat.appDraft.discarded);
    }, [drafts, field, offline, tell, t]);
    const release = useCallback(() => drafts?.release(field), [drafts, field]);
    const undo = useCallback(() => {
        haptics.selection();
        drafts?.undo(field);
    }, [drafts, field]);
    // One that says nothing is no draft: there would be nothing to read or to send.
    if (!found || !words?.lines) return null;
    return { ...found, ...words, use, release, discard, undo };
}

/** Every draft of an AI app, for the list of chats. */
export function useAppDrafts(drafts: AppDrafts | undefined) {
    return useSyncExternalStore(drafts?.subscribe ?? never, () => drafts?.get() ?? null);
}
