import { useEffect, useState } from "react";

import { useDataState } from "@/features/data/data";
import { log } from "@/platform/log";

/** The parts of the Tasks tab, in their order. */
export const PARTS = ["todo", "mine", "projects"] as const;
export type Part = (typeof PARTS)[number];

const KEY = "tasks.part";
const isPart = (value: string | null): value is Part => PARTS.includes(value as Part);

/** The part that is shown: at first the one that was used last, on this device. */
export function usePart(): [Part, (part: Part) => void] {
    const state = useDataState();
    const store = state.status === "ready" ? state.data.store : null;
    const [chosen, setChosen] = useState<Part | null>(null);
    const [last, setLast] = useState<Part>("todo");
    useEffect(() => {
        store?.mark(KEY).then(
            (value) => isPart(value) && setLast(value),
            (error: Error) => log.warn("tasks.part_not_read", { name: error.name })
        );
    }, [store]);
    const choose = (part: Part) => {
        setChosen(part);
        store
            ?.setMark(KEY, part)
            .catch((error: Error) => log.warn("tasks.part_not_kept", { name: error.name }));
    };
    return [chosen ?? last, choose];
}
