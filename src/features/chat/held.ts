/** The one message that was lifted out of the chat for its menu. Its row leaves the place empty. */
import { type RefObject, useEffect, useRef, useSyncExternalStore } from "react";
import type { HostInstance } from "react-native";

let held: string | null = null;
const listeners = new Set<() => void>();

export function setHeld(id: string | null) {
    if (held === id) return;
    held = id;
    for (const tell of listeners) tell();
}

const listen = (tell: () => void) => {
    listeners.add(tell);
    return () => void listeners.delete(tell);
};

export const useIsHeld = (id: string | null): boolean =>
    useSyncExternalStore(listen, () => id !== null && held === id);

interface Row {
    ref: RefObject<HostInstance | null>;
    /** It does not say who wrote it: the message above it does. */
    joined: boolean;
}
/** A message can have several: a thread shows the one it is about, over the chat. The last is seen. */
const rows = new Map<string, readonly Row[]>();
const keepRow = (id: string, row: Row) => {
    rows.set(id, [...(rows.get(id) ?? []), row]);
    return () => {
        const left = rows.get(id)?.filter((one) => one !== row) ?? [];
        if (left.length) rows.set(id, left);
        else rows.delete(id);
    };
};

/** For the row of a message, so that its menu can come out of it. */
export function useRow(id: string | null, ref: Row["ref"], joined: boolean) {
    const kept = useRef<Row>(null);
    useEffect(() => {
        if (id === null) return;
        const row = { ref, joined: false };
        kept.current = row;
        return keepRow(id, row);
    }, [id, ref]);
    // Its place among the rows of the message stays, also when the one above it goes.
    useEffect(() => {
        if (kept.current) kept.current.joined = joined;
    }, [id, ref, joined]);
}

/** The top of that row on the screen, now: a chat can move while the menu is open. */
export function whereIs(id: string, then: (top: number | null, joined: boolean) => void) {
    let told = false;
    const row = rows.get(id)?.at(-1);
    const tell = (top: number | null) => {
        if (!told) then(top, !!row?.joined);
        told = true;
    };
    row?.ref.current?.measureInWindow((_x, y, _width, height) => tell(height ? y : null));
    // It answers at once, or the row is not there any more.
    tell(null);
}
