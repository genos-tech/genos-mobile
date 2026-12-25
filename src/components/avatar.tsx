import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";

import { colors, icons, radius } from "@/theme";

import { ThemedText } from "./themed-text";

/** Stands for a person (first letter), a group or a project. The name next to it is what is read. */
export function Avatar({
    name,
    kind = "person",
    size,
    online,
    onSheet,
}: {
    name: string;
    kind?: "person" | "group" | "project";
    size: number;
    /** Draws the green dot. Say it in words next to it. */
    online?: boolean;
    /** On a card of a sheet, whose ground is the usual one of a picture. */
    onSheet?: boolean;
}) {
    const dot = Math.round(size * 0.29);
    const circle = (
        <View
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            style={{
                width: size,
                height: size,
                borderRadius: radius.full,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.separator,
                backgroundColor: onSheet ? colors.fill2 : colors.fill,
                alignItems: "center",
                justifyContent: "center",
            }}
        >
            {kind === "person" ? (
                <ThemedText
                    // Its circle has a fixed size, so the letter has too.
                    allowFontScaling={false}
                    style={{
                        fontSize: Math.round(size * 0.42),
                        fontWeight: "600",
                        color: colors.textSecondary,
                    }}
                >
                    {/* A whole character, also when it is not a single unit of text. */}
                    {[...name][0]?.toLocaleUpperCase() ?? ""}
                </ThemedText>
            ) : (
                <SymbolView
                    name={kind === "group" ? "person.2.fill" : icons.taskFilled}
                    tintColor={colors.textSecondary}
                    size={Math.round(size * 0.46)}
                />
            )}
        </View>
    );
    if (!online) return circle;
    return (
        <View>
            {circle}
            <View
                testID="online-dot"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{
                    position: "absolute",
                    bottom: 0,
                    end: 0,
                    width: dot,
                    height: dot,
                    borderRadius: radius.full,
                    borderWidth: 2,
                    borderColor: colors.background,
                    backgroundColor: colors.online,
                }}
            />
        </View>
    );
}
