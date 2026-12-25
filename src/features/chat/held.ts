/** The one message that was lifted out of the chat for its menu. Its row leaves the place empty. */
import { type RefObject, useEffect, useSyncExternalStore } from "react";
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

type Row = RefObject<HostInstance | null>;
const rows = new Map<string, Row>();
const keepRow = (id: string, row: Row) => {
    rows.set(id, row);
    return () => {
        // Another screen can show the same message meanwhile.
        if (rows.get(id) === row) rows.delete(id);
    };
};

/** For the row of a message, so that its menu can come out of it. */
export const useRow = (id: string | null, row: Row) =>
    useEffect(() => (id === null ? undefined : keepRow(id, row)), [id, row]);

/** The top of that row on the screen, now: a chat can move while the menu is open. */
export function whereIs(id: string, then: (top: number | null) => void) {
    let told = false;
    const tell = (top: number | null) => {
        if (!told) then(top);
        told = true;
    };
    rows.get(id)?.current?.measureInWindow((_x, y, _width, height) => tell(height ? y : null));
    // It answers at once, or the row is not there any more.
    tell(null);
}
