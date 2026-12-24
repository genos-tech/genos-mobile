import type { ComponentProps } from "react";
import { Text, type TextStyle } from "react-native";

import { ThemedText } from "@/components/themed-text";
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
        <ThemedText {...text}>
            {before}
            {/* Only the weight: size and color come from the sentence around it. */}
            {name ? <Text style={{ fontWeight: nameWeight }}>{name}</Text> : null}
            {after}
        </ThemedText>
    );
}
