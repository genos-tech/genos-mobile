/**
 * A short line of people's words with its mentions and links coloured as in a sent message
 * (`message-body.tsx`). It takes the marks (`shared/marks.ts`): nothing is guessed from the words.
 */
import type { ComponentProps } from "react";
import type { TextStyle } from "react-native";

import { EmojiText, type Run } from "@/features/emoji/emoji-text";
import { colors } from "@/theme";
import { findMarks } from "@shared/marks";

const LOOK: Record<"@" | "#", TextStyle> = {
    "@": { color: colors.accentText, backgroundColor: colors.accentSubtle },
    // A "#" name is a link, which has no ground behind it.
    "#": { color: colors.accentText },
};

/** The words in runs, the marks with their colour. Runs that have a look of their own keep it. */
export function markedRuns(words: string | Run[], marks: readonly string[] = []): Run[] {
    const runs = typeof words === "string" ? [{ text: words }] : words;
    const found = findMarks(runs.map((run) => run.text).join(""), marks);
    if (!found.length) return runs;
    const out: Run[] = [];
    let start = 0;
    for (const run of runs) {
        const end = start + run.text.length;
        let at = start;
        const take = (to: number, look?: TextStyle) => {
            if (to <= at) return;
            const style = look ? { ...run.style, ...look } : run.style;
            out.push({
                ...run,
                text: run.text.slice(at - start, to - start),
                ...(style && { style }),
            });
            at = to;
        };
        for (const mark of found) {
            if (mark.to <= at || mark.from >= end) continue;
            take(mark.from);
            take(Math.min(mark.to, end), LOOK[mark.sign]);
        }
        take(end);
        start = end;
    }
    return out;
}

export function MarkedText({
    text,
    marks,
    ...props
}: Omit<ComponentProps<typeof EmojiText>, "text"> & {
    text: string | Run[];
    marks?: readonly string[];
}) {
    return <EmojiText {...props} text={markedRuns(text, marks)} />;
}
