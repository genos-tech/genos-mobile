import { Pressable, ScrollView } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";
import { type ChatFilter, FILTERS } from "@shared/chat-row";

const HEIGHT = 34;

export function FilterChips({
    value,
    onChange,
}: {
    value: ChatFilter;
    onChange: (filter: ChatFilter) => void;
}) {
    const t = useMessages();
    return (
        <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: spacing.sm, paddingHorizontal: spacing.md }}
        >
            {(Object.keys(FILTERS) as ChatFilter[]).map((filter) => {
                const selected = filter === value;
                return (
                    <Pressable
                        key={filter}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => onChange(filter)}
                        // The chip is lower than a comfortable target; what is tapped is not.
                        style={{ minHeight: MIN_TOUCH, justifyContent: "center" }}
                    >
                        {({ pressed }) => (
                            <ThemedText
                                variant="secondary"
                                style={{
                                    minHeight: HEIGHT,
                                    paddingVertical: 7,
                                    paddingHorizontal: 14,
                                    borderRadius: radius.full,
                                    overflow: "hidden",
                                    fontWeight: "500",
                                    backgroundColor: selected ? colors.accentSubtle : colors.fill,
                                    color: selected ? colors.accentText : colors.text,
                                    opacity: pressed ? 0.6 : 1,
                                }}
                            >
                                {t.chats.filters[filter]}
                            </ThemedText>
                        )}
                    </Pressable>
                );
            })}
        </ScrollView>
    );
}
