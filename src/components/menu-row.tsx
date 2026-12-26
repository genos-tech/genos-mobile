import { SymbolView } from "expo-symbols";
import { ActivityIndicator, View } from "react-native";

import { colors, spacing, useIconScale, useLargeText } from "@/theme";

import { Menu, type MenuItem } from "./menu";
import { CardRow, type Place } from "./rows";
import { ThemedText } from "./themed-text";

/** What is set now, and a menu of the others where it is tapped. */
export function MenuRow({
    place,
    name,
    value,
    items,
    disabled,
    busy,
    onSheet,
    testPress,
}: {
    place: Place;
    name: string;
    value: string;
    items: MenuItem[];
    disabled?: boolean;
    busy?: boolean;
    onSheet?: boolean;
    testPress?: string;
}) {
    const scale = useIconScale();
    const large = useLargeText();
    return (
        <Menu
            label={name}
            value={value}
            items={items}
            disabled={disabled || busy}
            testPress={testPress}
        >
            {(held) => (
                <CardRow
                    {...place}
                    onSheet={onSheet}
                    held={held}
                    style={{
                        flexDirection: large ? "column" : "row",
                        alignItems: large ? "flex-start" : "center",
                        justifyContent: "space-between",
                        columnGap: spacing.md,
                        minHeight: 52,
                        paddingVertical: spacing.sm,
                    }}
                >
                    <ThemedText>{name}</ThemedText>
                    <View
                        style={{
                            flexShrink: 1,
                            // A value of two lines leaves room for the arrows beside it.
                            alignSelf: large ? "stretch" : undefined,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 6,
                        }}
                    >
                        <ThemedText
                            style={{
                                flexShrink: 1,
                                color: colors.textSecondary,
                                fontVariant: ["tabular-nums"],
                            }}
                        >
                            {value}
                        </ThemedText>
                        {busy ? (
                            <ActivityIndicator color={colors.textSecondary} />
                        ) : (
                            <SymbolView
                                name="chevron.up.chevron.down"
                                size={13 * scale}
                                tintColor={colors.textTertiary}
                            />
                        )}
                    </View>
                </CardRow>
            )}
        </Menu>
    );
}
