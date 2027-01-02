import { View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { colors, radius } from "@/theme";
import type { Tag } from "@shared/task-server";

/** How bright a "#rrggbb" color is to the eye, from 0 to 1 (WCAG). */
const luminance = (color: string) => {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
        const part = parseInt(color.slice(at, at + 2), 16) / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The words' own color where it can be read on the tag's, else black or white, which can. */
export function readableOn(ground: string, words: string): string {
    const named: Record<string, number> = { white: 1, black: 0 };
    if (!/^#[0-9a-f]{6}$/i.test(ground)) return words;
    const under = luminance(ground);
    const over = named[words] ?? (/^#[0-9a-f]{6}$/i.test(words) ? luminance(words) : undefined);
    if (over === undefined) return words;
    const ratio = (Math.max(under, over) + 0.05) / (Math.min(under, over) + 0.05);
    if (ratio >= 4.5) return words;
    return (under + 0.05) / 0.05 >= 1.05 / (under + 0.05) ? "black" : "white";
}

/** `oneLine`: a long name ends in "…", for a row where it stands among other small words. */
export function TagChip({ tag, oneLine }: { tag: Tag; oneLine?: boolean }) {
    return (
        <View
            style={{
                flexShrink: 1,
                paddingHorizontal: 9,
                paddingVertical: 2,
                borderRadius: radius.full,
                backgroundColor: tag.color || colors.fill,
            }}
        >
            <ThemedText
                variant="footnote"
                numberOfLines={oneLine ? 1 : undefined}
                style={{
                    fontWeight: "500",
                    color:
                        tag.color && tag.textColor
                            ? readableOn(tag.color, tag.textColor)
                            : tag.textColor || colors.text,
                }}
            >
                {tag.name}
            </ThemedText>
        </View>
    );
}

export function TagChips({ tags }: { tags: Tag[] }) {
    return (
        <View
            style={{
                flexDirection: "row",
                flexWrap: "wrap",
                justifyContent: "flex-end",
                flexShrink: 1,
                gap: 6,
            }}
        >
            {tags.map((tag) => (
                <TagChip key={tag.name} tag={tag} />
            ))}
        </View>
    );
}
