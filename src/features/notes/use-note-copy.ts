import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";

import { useDataState } from "@/features/data/data";
import { log } from "@/platform/log";
import type { NoteKind } from "@shared/links";
import type { NoteCopy } from "@shared/kept-notes";

/** What the person wrote in the editor is with the server this long after they left it. */
export const SAVED_AFTER_MS = 2_000;
/** A request that did not arrive is tried again: the connection may never have gone. */
export const RETRY_MS = 5_000;
const never = () => () => {};

/**
 * The device's copy of one note, asked for again from the server while the note is in front and
 * after it was left. `undefined`: the device is being asked; `null`: it has none. `gone`: the
 * server does not give this person the note. `offline`: it cannot be reached.
 */
export function useNoteCopy(kind: NoteKind, id: string) {
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const cut = useSyncExternalStore(
        data?.notes.subscribe ?? never,
        () => data?.notes.isOffline() ?? false
    );
    // The first request without a connection says so before the live connection does.
    const [unreached, setUnreached] = useState(false);
    const [gone, setGone] = useState(false);
    const [copy, setCopy] = useState<NoteCopy | null | undefined>(undefined);
    const copies = data?.noteCopies;
    const [openedAt] = useState(() => Date.now());

    // What was read before the person wrote here is not shown again.
    const wrote = useRef(false);
    const edited = useCallback(() => {
        wrote.current = true;
        setCopy(null);
        void copies?.edited(kind, id).catch(() => {});
    }, [copies, kind, id]);

    useFocusEffect(
        useCallback(() => {
            if (!copies || !data) return;
            // Back on a page that was written in: it says so only once, and more may be written.
            if (wrote.current) edited();
            let lost = false;
            let again: ReturnType<typeof setTimeout> | undefined;
            let front = true;
            const renew = async () => {
                clearTimeout(again);
                const answer = await copies.refresh(kind, id);
                lost = answer === "offline";
                setUnreached(lost);
                if (lost && front) again = setTimeout(() => void quietly(), RETRY_MS);
                if (answer === "gone") setGone(true);
                if (answer === "failed" || answer === "offline" || answer === "held") return;
                setCopy(await copies.read(kind, id));
            };
            // A database that has closed meanwhile (a sign-out) leaves nothing to show anew.
            const quietly = () => renew().catch(() => {});
            // A new connection is heard of here.
            const unsubscribe = data.notes.subscribe(() => {
                if (lost && !data.notes.isOffline()) void quietly();
            });
            void copies
                .read(kind, id)
                .catch(() => null)
                .then((kept) => {
                    // Read off a real phone, next to when the editor shows its own text.
                    if (kept) log.timing("note_copy.read", { ms: Date.now() - openedAt });
                    setCopy((shown) => (shown === undefined ? kept : shown));
                    return quietly();
                });
            return () => {
                front = false;
                clearTimeout(again);
                unsubscribe();
                copies.left(kind, id);
                setTimeout(() => void quietly(), SAVED_AFTER_MS);
            };
        }, [copies, data, kind, id, openedAt, edited])
    );
    // For the page to draw while it loads. A page (HTML) note's copy holds its words alone.
    const stored = useCallback(async () => {
        const kept = await copies?.current(kind, id);
        return kept && !kept.html && kept.body.length > 0
            ? { title: kept.title, body: kept.body }
            : null;
    }, [copies, kind, id]);
    // A device whose database did not open has no copy.
    return {
        copy: state.status === "failed" ? null : copy,
        offline: cut || unreached,
        gone,
        stored,
        edited,
    };
}
