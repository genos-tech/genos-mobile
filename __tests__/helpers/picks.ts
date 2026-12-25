/** Answers the sheet of choices for the screens under test, which only ask for it. */
import { currentDay } from "@/features/pick/day";
import { currentPick } from "@/features/pick/pick";

export interface Asked {
    title: string;
    names: string[];
    /** The one that is ticked, if any. */
    ticked: string[];
}

/**
 * Takes the names one after the other, each time the sheet is asked for. With none left, the
 * sheet stays open. The sheet for a day takes one such as "2026-03-04". Returns what was asked.
 */
export function picks(push: jest.Mock, ...names: string[]): Asked[] {
    const asked: Asked[] = [];
    push.mockImplementation((path: string) => {
        if (path === "/day") {
            const { title, day, none, onPick } = currentDay()!;
            asked.push({ title, names: [], ticked: [day ?? none ?? ""] });
            const wanted = names.shift();
            if (wanted !== undefined) onPick(wanted === none ? null : wanted);
            return;
        }
        if (path !== "/pick") return;
        const { title, options, onPick } = currentPick()!;
        asked.push({
            title,
            names: options.map(({ name }) => name),
            ticked: options.filter(({ selected }) => selected).map(({ name }) => name),
        });
        const wanted = names.shift();
        if (wanted === undefined) return;
        const option = options.find(({ name }) => name === wanted);
        if (!option) throw new Error(`no ${wanted} in ${options.map(({ name }) => name)}`);
        onPick(option.key);
    });
    return asked;
}
