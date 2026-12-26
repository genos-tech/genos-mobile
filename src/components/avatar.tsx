import { SymbolView } from "expo-symbols";
import { Image, StyleSheet, View } from "react-native";

import { type PictureOf, usePicture } from "@/features/pictures/use-picture";
import { colors, icons, radius } from "@/theme";

import { ThemedText } from "./themed-text";

/** Of the size, as the web app's. */
const TEAM_CORNER = 0.28;

/**
 * Stands for a person, a group, a project or a team: their picture, else the first letter or a
 * symbol. A team is a rounded square, as on the web. The name next to it is what is read.
 */
export function Avatar({
    name,
    letters,
    kind = "person",
    size,
    online,
    onSheet,
    userId,
    projectId,
    path,
}: PictureOf & {
    name: string;
    /** In place of the first letter, where that is not enough to tell two apart. */
    letters?: string;
    kind?: "person" | "group" | "project" | "team";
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
                borderRadius: kind === "team" ? size * TEAM_CORNER : radius.full,
                borderCurve: "continuous",
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.separator,
                backgroundColor: onSheet ? colors.fill2 : colors.fill,
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
            }}
        >
            {kind === "person" || kind === "team" ? (
                <ThemedText
                    // Its circle has a fixed size, so the letter has too.
                    allowFontScaling={false}
                    style={{
                        fontSize: Math.round(size * (letters && letters.length > 1 ? 0.36 : 0.42)),
                        fontWeight: "600",
                        color: colors.textSecondary,
                    }}
                >
                    {/* A whole character, also when it is not a single unit of text. */}
                    {letters ?? [...name][0]?.toLocaleUpperCase() ?? ""}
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
        <View testID="picture-with-dot" style={{ width: size, height: size }}>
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
