/** The line that says what a report or a block did, with one thing to do about it. */
import { useSyncExternalStore } from "react";

import { announce, noticeMs } from "@/platform/screen-reader";

export interface Toast {
    text: string;
    /** "done" shows a tick, "problem" an exclamation mark. */
    tone: "done" | "problem";
    action?: { title: string; run: () => void };
}

let shown: Toast | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(toast: Toast | null) {
    shown = toast;
    listeners.forEach((listener) => listener());
}

export function hideToast() {
    clearTimeout(timer);
    set(null);
}

export function showToast(toast: Toast) {
    clearTimeout(timer);
    set(toast);
    announce(toast.action ? `${toast.text} ${toast.action.title}` : toast.text);
    // Twice as long with something to do: it has to be read first.
    timer = setTimeout(hideToast, noticeMs() * (toast.action ? 2 : 1));
}

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};

export const useToast = (): Toast | null => useSyncExternalStore(subscribe, () => shown);
