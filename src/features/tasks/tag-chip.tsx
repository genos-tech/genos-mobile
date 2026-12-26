import { View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { colors, radius } from "@/theme";
import type { Tag } from "@shared/task-server";

export function TagChip({ tag }: { tag: Tag }) {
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
                style={{ fontWeight: "500", color: tag.textColor || colors.text }}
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
