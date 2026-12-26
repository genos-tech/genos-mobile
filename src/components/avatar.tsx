import { SymbolView } from "expo-symbols";
import { Image, Settings, StyleSheet, View } from "react-native";

import { type PictureOf, usePicture } from "@/features/pictures/use-picture";
import { colors, icons, radius } from "@/theme";

import { ThemedText } from "./themed-text";

/**
 * Stands for a person, a group or a project: their picture, else the first letter or a symbol. The
 * name next to it is what is read.
 */
export function Avatar({
    name,
    kind = "person",
    size,
    online,
    onSheet,
    userId,
    projectId,
    path,
}: PictureOf & {
    name: string;
    kind?: "person" | "group" | "project";
    size: number;
    /** Draws the green dot. Say it in words next to it. */
    online?: boolean;
    /** On a card of a sheet, whose ground is the usual one of a picture. */
    onSheet?: boolean;
}) {
    const dot = Math.round(size * 0.29);
    const picture = usePicture({ userId, projectId, path });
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
                overflow: "hidden",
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
            {/* Over the letter, which stays there while the picture is read. */}
            {picture.uri ? (
                <Image
                    testID="picture"
                    source={{ uri: picture.uri }}
                    onError={picture.onLost}
                    accessible={false}
                    style={StyleSheet.absoluteFill}
                />
            ) : null}
        </View>
    );
    if (!online) return circle;
    return (
        // The picture's own size: a row that stacks at large text stretches a view that has none,
        // and the dot, placed from its end, then stands at the far side of the row.
        <View
            testID="picture-with-dot"
            // Probe only: as it was before, for the picture to compare with.
            style={
                Settings.get("genosTestPress") === "probe-dot-before"
                    ? undefined
                    : { width: size, height: size }
            }
        >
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
