import { useFocusEffect } from "expo-router";
import { useCallback, useState, useSyncExternalStore } from "react";

import { useDataState } from "@/features/data/data";
import type { NoteKind } from "@shared/links";
import type { NoteCopy } from "@shared/kept-notes";

/** What the person wrote in the editor is with the server this long after they left it. */
export const SAVED_AFTER_MS = 2_000;
const never = () => () => {};

/**
 * The device's copy of one note, asked for again from the server while the note is in front and
 * after it was left. `undefined`: the device is being asked; `null`: it has none.
 */
export function useNoteCopy(kind: NoteKind, id: string) {
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const offline = useSyncExternalStore(
        data?.notes.subscribe ?? never,
        () => data?.notes.isOffline() ?? false
    );
    const [copy, setCopy] = useState<NoteCopy | null | undefined>(undefined);
    const copies = data?.noteCopies;

    useFocusEffect(
        useCallback(() => {
            if (!copies) return;
            /**
             * A screen that opened without a copy stays without one: a cover must not come down
             * over an editor that is in use.
             */
            const renew = async () => {
                const answer = await copies.refresh(kind, id);
                if (answer === "failed") return;
                const kept = await copies.read(kind, id);
                setCopy((shown) => (shown ? kept : shown));
            };
            // A database that has closed meanwhile (a sign-out) leaves nothing to show anew.
            const quietly = () => renew().catch(() => {});
            void copies
                .read(kind, id)
                .catch(() => null)
                .then((kept) => {
                    setCopy((shown) => (shown === undefined ? kept : shown));
                    return quietly();
                });
            return () => void setTimeout(() => void quietly(), SAVED_AFTER_MS);
        }, [copies, kind, id])
    );
    // A device whose database did not open has no copy.
    return { copy: state.status === "failed" ? null : copy, offline };
}
