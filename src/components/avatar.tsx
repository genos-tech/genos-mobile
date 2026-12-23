import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";

import { colors, radius } from "@/theme";

import { ThemedText } from "./themed-text";

/** Stands for a person (first letter), a group or a project. The name next to it is what is read. */
export function Avatar({
    name,
    kind = "person",
    size,
}: {
    name: string;
    kind?: "person" | "group" | "project";
    size: number;
}) {
    return (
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
                backgroundColor: colors.fill,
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
                    name={kind === "group" ? "person.2.fill" : "list.bullet.rectangle.fill"}
                    tintColor={colors.textSecondary}
                    size={Math.round(size * 0.46)}
                />
            )}
        </View>
    );
}
