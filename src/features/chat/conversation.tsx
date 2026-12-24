import { useIsFocused } from "expo-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type ColorValue, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Pill } from "@/components/pill";
import { ThemedText } from "@/components/themed-text";
import { useOfflineSince } from "@/features/chats/use-chats";
import { stopOpening } from "@/features/files/use-files";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useSize } from "@/platform/size";
import { useToday } from "@/platform/use-today";
import { colors, spacing } from "@/theme";
import { format } from "@shared/format";

/** A list with the field to write over its end. Both move up with the keyboard. */
export function ListWithField({
    field,
    onFieldGrew,
    ground,
    top,
    children,
}: {
    field: ReactNode;
    ground: ColorValue;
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
            automaticOffset
            // The room under the field for the home indicator is not needed with a keyboard.
            keyboardVerticalOffset={spacing.sm - insets.bottom}
            style={{ flex: 1, backgroundColor: ground }}
        >
            {top}
            <View style={{ flex: 1 }}>
                {children(height + spacing.sm)}
                {field ? (
                    <View
                        {...fieldSize}
                        style={{
                            position: "absolute",
                            bottom: 0,
                            start: 0,
                            end: 0,
                            paddingHorizontal: 12,
                            paddingTop: spacing.sm,
                            paddingBottom: Math.max(insets.bottom, spacing.sm),
                        }}
                    >
                        {field}
                    </View>
                ) : null}
            </View>
        </KeyboardAvoidingView>
    );
}

/** The messages of a chat or a thread. */
export function Conversation({
    children,
    ...field
}: Omit<Parameters<typeof ListWithField>[0], "ground" | "top">) {
    const t = useMessages();
    const times = useTimes();
    const now = useToday();
    const offlineSince = useOfflineSince();
    const focused = useIsFocused();
    useEffect(() => (focused ? stopOpening : undefined), [focused]);
    return (
        <ListWithField
            {...field}
            ground={colors.background}
            top={
                offlineSince === null ? null : (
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
                )
            }
        >
            {children}
        </ListWithField>
    );
}

/** A small title with a second line, for the bar at the top. */
export function BarTitle({ name, detail }: { name: string; detail: string }) {
    return (
        <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={`${name}, ${detail}`}
            style={{ alignItems: "center" }}
        >
            {/* The bar has a fixed height, as the system's own title has. */}
            <ThemedText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                {name}
            </ThemedText>
            <ThemedText variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                {detail}
            </ThemedText>
        </View>
    );
}
