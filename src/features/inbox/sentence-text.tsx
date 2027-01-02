import type { ComponentProps } from "react";
import type { TextStyle } from "react-native";

import type { ThemedText } from "@/components/themed-text";
import { EmojiText } from "@/features/emoji/emoji-text";
import type { Sentence } from "@shared/inbox-row";

/**
 * A sentence in which the person's name stands out. Names and titles in it are plain text; only
 * the reaction in "reacted X to your message" is drawn as its picture.
 */
export function SentenceText({
    sentence,
    nameWeight,
    ...text
}: Omit<ComponentProps<typeof ThemedText>, "children"> & {
    sentence: Sentence;
    nameWeight: TextStyle["fontWeight"];
}) {
    const { before, name, after, emoji = "" } = sentence;
    const at = emoji ? after.indexOf(emoji) : -1;
    const rest =
        at < 0
            ? [{ text: after, plain: true }]
            : [
                  { text: after.slice(0, at), plain: true },
                  { text: emoji },
                  { text: after.slice(at + emoji.length), plain: true },
              ];
    return (
        <EmojiText
            {...text}
            text={[
                { text: before, plain: true },
                // Only the weight: size and color come from the sentence around it.
                { text: name, style: { fontWeight: nameWeight }, plain: true },
                ...rest,
            ].filter((run) => run.text)}
        />
    );
}
