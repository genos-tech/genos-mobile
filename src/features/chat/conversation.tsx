import { useIsFocused } from "expo-router";
import { SymbolView } from "expo-symbols";
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from "react";
import { StyleSheet, useColorScheme, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useBarRoom } from "@/components/bar-room";
import { Pill } from "@/components/pill";
import { ThemedText } from "@/components/themed-text";
import { useOfflineSince } from "@/features/chats/use-chats";
import { stopOpening } from "@/features/files/use-files";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useSize } from "@/platform/size";
import { useToday } from "@/platform/use-today";
import { colors, palette, spacing } from "@/theme";
import { format } from "@shared/format";

/** A list with the field to write over its end. Both move up with the keyboard. */
export function ListWithField({
    field,
    hidden = false,
    fieldHidden = false,
    onFieldGrew,
    ground,
    top,
    children,
}: {
    field: ReactNode;
    /** Something lies over it, so it is not read aloud. */
    hidden?: boolean;
    /** The field is not seen for a while, and keeps its place and its text. */
    fieldHidden?: boolean;
    ground: "background" | "grouped";
    /** Above the list. */
    top?: ReactNode;
    /** Once the messages were given the new height of it. */
    onFieldGrew?: (by: number) => void;
    /** Gets the height that the field covers. */
    children: (covered: number) => ReactNode;
}) {
    const insets = useSafeAreaInsets();
    const [height, setHeight] = useState(0);
    const fieldSize = useSize((size) => setHeight(size.height));
    const before = useRef(0);
    useEffect(() => {
        onFieldGrew?.(height - before.current);
        before.current = height;
    }, [height, onFieldGrew]);
    return (
        <KeyboardAvoidingView
            behavior="padding"
            accessibilityElementsHidden={hidden}
            importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
            automaticOffset
            // The room under the field for the home indicator is not needed with a keyboard.
            keyboardVerticalOffset={spacing.sm - insets.bottom}
            style={{ flex: 1, backgroundColor: colors[ground] }}
        >
            {top}
            <View style={{ flex: 1 }}>
                {children(height + spacing.sm)}
                {field ? (
                    <View
                        {...fieldSize}
                        pointerEvents={fieldHidden ? "none" : "auto"}
                        accessibilityElementsHidden={fieldHidden}
                        importantForAccessibility={fieldHidden ? "no-hide-descendants" : "auto"}
                        style={{
                            opacity: fieldHidden ? 0 : 1,
                            position: "absolute",
                            bottom: 0,
                            start: 0,
                            end: 0,
                            paddingHorizontal: 12,
                            paddingTop: spacing.sm,
                            paddingBottom: Math.max(insets.bottom, spacing.sm),
                        }}
                    >
                        <Fade ground={ground} />
                        {field}
                    </View>
                ) : null}
            </View>
        </KeyboardAvoidingView>
    );
}

/**
 * What scrolls under the field fades into the ground there. Seen through the glass of the field and
 * in the gaps around it, it made the words of both hard to read.
 */
function Fade({ ground }: { ground: "background" | "grouped" }) {
    const color = palette[useColorScheme() === "dark" ? "dark" : "light"][ground];
    return (
        <View
            pointerEvents="none"
            style={[
                StyleSheet.absoluteFill,
                {
                    backgroundImage: `linear-gradient(to bottom, ${color}00 0px, ${color}e6 24px, ${color} 40px)`,
                },
            ]}
        />
    );
}

/** The messages of a chat or a thread. */
export function Conversation({
    notice,
    noticeIcon = "questionmark.bubble",
    above,
    children,
    ...field
}: Omit<Parameters<typeof ListWithField>[0], "ground" | "top"> & {
    /** One line above the messages. */
    notice?: string | null;
    noticeIcon?: ComponentProps<typeof Pill>["icon"];
    /** What stays over the messages. */
    above?: ReactNode;
}) {
    const t = useMessages();
    const times = useTimes();
    const now = useToday();
    const offlineSince = useOfflineSince();
    const focused = useIsFocused();
    useEffect(() => (focused ? stopOpening : undefined), [focused]);
    return (
        <ListWithField
            {...field}
            ground="background"
            top={
                <>
                    {above}
                    {offlineSince === null ? null : (
                        // Above the list, not over it: it would hide a name.
                        <View
                            style={{
                                alignItems: "center",
                                paddingVertical: spacing.sm,
                                paddingHorizontal: spacing.md,
                            }}
                        >
                            <Pill
                                icon="wifi.slash"
                                text={format(t.chat.offline, {
                                    time: times.moment(offlineSince, now),
                                })}
                            />
                        </View>
                    )}
                    {notice ? (
                        <View
                            style={{
                                alignItems: "center",
                                paddingTop: offlineSince === null ? spacing.sm : 0,
                                paddingBottom: spacing.sm,
                                paddingHorizontal: spacing.md,
                            }}
                        >
                            <Pill icon={noticeIcon} text={notice} />
                        </View>
                    ) : null}
                </>
            }
        >
            {children}
        </ListWithField>
    );
}

/** A small title with a second line, for the bar at the top. */
export function BarTitle({
    name,
    detail,
    picture,
    muted,
}: {
    name: string;
    detail?: string;
    /** It sends no notifications. */
    muted?: string | null;
    /** Before the words: whose chat it is. */
    picture?: ReactNode;
}) {
    const maxWidth = useBarRoom();
    return (
        <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={[name, detail, muted].filter(Boolean).join(", ")}
            style={{ maxWidth, flexDirection: "row", alignItems: "center", gap: spacing.sm }}
        >
            {picture}
            <View style={{ flexShrink: 1, alignItems: picture ? "flex-start" : "center" }}>
                {/* The bar has a fixed height, as the system's own title has. */}
                <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs }}>
                    <ThemedText
                        variant="headline"
                        numberOfLines={1}
                        maxFontSizeMultiplier={1.2}
                        style={{ flexShrink: 1 }}
                    >
                        {name}
                    </ThemedText>
                    {muted ? (
                        <SymbolView
                            testID="mark-muted"
                            name="bell.slash.fill"
                            tintColor={colors.textTertiary}
                            size={14}
                        />
                    ) : null}
                </View>
                {detail ? (
                    <ThemedText variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                        {detail}
                    </ThemedText>
                ) : null}
            </View>
        </View>
    );
}
