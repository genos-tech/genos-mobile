import type { ComponentProps } from "react";
import type { TextStyle } from "react-native";

import type { ThemedText } from "@/components/themed-text";
import { EmojiText } from "@/features/emoji/emoji-text";
import type { Sentence } from "@shared/inbox-row";

/** A sentence in which the person's name stands out. */
export function SentenceText({
    sentence,
    nameWeight,
    ...text
}: Omit<ComponentProps<typeof ThemedText>, "children"> & {
    sentence: Sentence;
    nameWeight: TextStyle["fontWeight"];
}) {
    const { before, name, after } = sentence;
    return (
        <EmojiText
            {...text}
            text={[
                { text: before },
                // Only the weight: size and color come from the sentence around it.
                { text: name, style: { fontWeight: nameWeight } },
                { text: after },
            ].filter((run) => run.text)}
        />
    );
}
