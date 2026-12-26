import { useSyncExternalStore } from "react";

import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { dateOf, useTimes } from "@/i18n/time";
import type { Capture, CaptureNotice, CaptureState } from "@shared/capture";
import { format } from "@shared/format";

const never = () => () => {};

/** Quick capture itself, or null while the person's data is not open. */
export function useCaptureActions(): Capture | null {
    const state = useDataState();
    return state.status === "ready" ? state.data.capture : null;
}

export function useCapture(): CaptureState | null {
    const capture = useCaptureActions();
    return useSyncExternalStore(capture?.subscribe ?? never, () => capture?.get() ?? null);
}

/** The middle of a day such as "2026-03-04", which is the same day in every way of counting. */
export function noonOf(day: string): number {
    const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
    return new Date(year, month - 1, date, 12).getTime();
}

/** What is said after saving. */
export function useNoticeText(): (notice: CaptureNotice) => string {
    const t = useMessages().capture;
    const times = useTimes();
    return ({ kind, item }) => {
        if (kind === "kept") return t.kept;
        if (kind === "undoing") return t.undoing;
        if (kind === "not-undone") return t.notUndone;
        if (item.kind === "note") return t.saved.note;
        if (item.kind === "task") {
            const project = item.project?.name;
            return project ? format(t.saved.taskIn, { project }) : t.saved.task;
        }
        const now = Date.now();
        const day = item.day ?? dateOf(now);
        if (day === dateOf(now)) return t.saved.todo;
        const at = noonOf(day);
        const tomorrow = new Date(now);
        tomorrow.setDate(tomorrow.getDate() + 1);
        if (day === dateOf(tomorrow.getTime())) return t.saved.todoTomorrow;
        return format(t.saved.todoLater, { day: times.coming(at, now, "inside") });
    };
}
