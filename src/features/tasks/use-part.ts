import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";

import { useChoice } from "@/features/choices/choices";
import { type Part, PARTS } from "@shared/choices";

export { type Part, PARTS } from "@shared/choices";

const isPart = (value: string): value is Part => PARTS.includes(value as Part);

/** The part that is shown: that of a link, else at first the one used last, on this device. */
export function usePart(): [Part, (part: Part) => void] {
    const [last, setLast] = useChoice("part");
    const [chosen, setChosen] = useState<Part | null>(null);
    const { part: asked } = useLocalSearchParams<{ part?: string }>();
    const router = useRouter();
    const wanted = asked && isPart(asked) ? asked : null;
    if (wanted && wanted !== chosen) setChosen(wanted);
    useEffect(() => {
        // Taken once: the next tap on the parts wins.
        if (wanted) router.setParams({ part: undefined });
    }, [wanted, router]);
    const choose = (part: Part) => {
        setChosen(part);
        setLast(part);
    };
    return [chosen ?? last, choose];
}
