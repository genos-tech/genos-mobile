/** The parts of a page that says what something is and who is in it: a project, a chat. */
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { ReactNode } from "react";
import { ActivityIndicator, Switch, View } from "react-native";

import { colors, spacing, useIconScale, useLargeText } from "@/theme";

import { Avatar } from "./avatar";
import { LineSymbol } from "./line-symbol";
import { CardRow, type Place } from "./rows";
import { ThemedText } from "./themed-text";

/** The picture of the page's head. */
export const HEAD_PICTURE = 84;
const FACE = 36;
const ICON = 22;
const GAP = 12;

/** What the page is about: its picture, its name, and at most one line about it. */
export function ProfileHead({
    picture,
    name,
    icon,
    line,
}: {
    picture: ReactNode;
    name: string;
    icon?: SymbolViewProps["name"];
    line?: string | null;
}) {
    return (
        <View
            style={{
                alignItems: "center",
                gap: spacing.sm,
                paddingTop: spacing.md,
                paddingHorizontal: spacing.md,
            }}
        >
            {picture}
            <ThemedText
                variant="title3"
                accessibilityRole="header"
                style={{ textAlign: "center" }}
            >
                {name}
            </ThemedText>
            {line ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    {icon ? (
                        <LineSymbol name={icon} size={13} tintColor={colors.textSecondary} />
                    ) : null}
                    <ThemedText variant="secondary" style={{ flexShrink: 1, textAlign: "center" }}>
                        {line}
                    </ThemedText>
                </View>
            ) : null}
        </View>
    );
}

/** One person, with what they are here at the end. */
export function PersonRow({
    place,
    name,
    role,
    detail,
    userId,
    picture,
    onPress,
}: {
    place: Place;
    name: string;
    role?: string | null;
    detail?: string | null;
    userId: string;
    picture: string;
    /** Opens their page. */
    onPress?: () => void;
}) {
    const large = useLargeText();
    return (
        <CardRow
            {...place}
            indent={FACE + GAP}
            label={[name, role, detail].filter(Boolean).join(", ")}
            onPress={onPress}
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: GAP,
                paddingVertical: 9,
            }}
        >
            <Avatar name={name} size={FACE} userId={userId} path={picture} />
            <View
                style={{
                    flex: 1,
                    flexDirection: large ? "column" : "row",
                    alignItems: large ? "flex-start" : "center",
                    gap: large ? 0 : spacing.sm,
                }}
            >
                <View style={{ flex: large ? undefined : 1 }}>
                    <ThemedText>{name}</ThemedText>
                    {detail ? <ThemedText variant="footnote">{detail}</ThemedText> : null}
                </View>
                {role ? <ThemedText variant="secondary">{role}</ThemedText> : null}
            </View>
        </CardRow>
    );
}

/** A fact: its name and what it is. */
export function DetailRow({ place, name, value }: { place: Place; name: string; value: string }) {
    const large = useLargeText();
    return (
        <CardRow
            {...place}
            label={`${name}, ${value}`}
            style={{
                flexDirection: large ? "column" : "row",
                justifyContent: "space-between",
                gap: spacing.sm,
                paddingVertical: 11,
            }}
        >
            <ThemedText>{name}</ThemedText>
            <ThemedText
                variant="secondary"
                style={{ flexShrink: 1, textAlign: large ? "left" : "right" }}
            >
                {value}
            </ThemedText>
        </CardRow>
    );
}

/**
 * Something to do here. It opens a screen when it has `opens`, is a switch when it has `on`, and
 * else happens at once.
 */
export function ActionRow({
    place,
    icon,
    text,
    detail,
    value,
    opens,
    on,
    color = "text",
    busy,
    onPress,
    onSheet,
}: {
    place: Place;
    icon: SymbolViewProps["name"];
    text: string;
    /** A second line below it. */
    detail?: string;
    value?: string;
    opens?: boolean;
    on?: boolean;
    color?: "text" | "accentText" | "danger";
    busy?: boolean;
    /** Left out for a row that only says something. */
    onPress?: () => void;
    onSheet?: boolean;
}) {
    const scale = useIconScale();
    return (
        <CardRow
            {...place}
            onSheet={onSheet}
            indent={ICON * scale + GAP}
            label={[text, value, detail].filter(Boolean).join(", ")}
            busy={busy}
            on={on}
            onPress={onPress}
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: GAP,
                minHeight: 52,
                paddingVertical: spacing.sm,
            }}
        >
            <View style={{ width: ICON * scale, alignItems: "center" }}>
                <SymbolView
                    name={icon}
                    tintColor={color === "text" ? colors.textSecondary : colors[color]}
                    size={ICON * scale}
                />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
                <ThemedText style={{ color: colors[color] }}>{text}</ThemedText>
                {detail ? <ThemedText variant="footnote">{detail}</ThemedText> : null}
            </View>
            {value ? (
                <ThemedText style={{ color: colors.textSecondary, fontVariant: ["tabular-nums"] }}>
                    {value}
                </ThemedText>
            ) : null}
            {busy ? (
                <ActivityIndicator color={colors.textSecondary} />
            ) : on !== undefined ? (
                // The row is what a screen reader finds.
                <Switch
                    accessible={false}
                    value={on}
                    onValueChange={onPress}
                    trackColor={{ true: colors.accent }}
                    // By itself it is at the top of its row.
                    style={{ alignSelf: "center" }}
                />
            ) : opens ? (
                <SymbolView
                    name="chevron.forward"
                    tintColor={colors.textTertiary}
                    size={14 * scale}
                />
            ) : null}
        </CardRow>
    );
}
