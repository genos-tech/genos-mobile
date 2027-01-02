import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { createContext, type ReactNode, use } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { useSize } from "@/platform/size";
import { colors, spacing, useLargeText } from "@/theme";

import { ThemedText } from "./themed-text";

interface MessageProps {
    icon?: SymbolViewProps["name"];
    title: string;
    body?: string;
    children?: ReactNode;
}

/** Of the window's height: what an empty screen gets, and how much of that is above its message. */
const PLACE = 0.54;
const ABOVE = 0.1;
/** A row of filters above it is counted in already. */
const BAR_ABOVE = 64;

/** The room above a message: only in an `EmptyPlace`, not in a sheet or a chat. */
const RoomAbove = createContext(0);

/**
 * What a list or a screen shows when it has nothing: empty, not found, failed, still on its way.
 *
 * Its content must never be stretched to its own height (`flexGrow: 1`). The system adds the room
 * of the bars around the content, so it could then be scrolled by that much and stay there, with
 * the rows behind the bar and nothing below them. So the message gets a place of its own instead:
 * tall enough to stand near the middle, and shorter than what the bars of any iPhone leave.
 */
export function EmptyPlace({
    children,
    taken = 0,
}: {
    children: ReactNode;
    /** The height of what stands above it on the screen, such as today's calendar. */
    taken?: number;
}) {
    const { height } = useWindowDimensions();
    const more = Math.max(0, taken - BAR_ABOVE);
    return (
        // No room above here: rows that stand for a list on its way start where its rows will.
        <View style={{ minHeight: Math.max(0, height * PLACE - more) }}>
            <RoomAbove value={Math.max(0, height * ABOVE - more)}>{children}</RoomAbove>
        </View>
    );
}

/** Says something in the middle of a place that has nothing else to show. */
export function Message({ icon, title, body, children }: MessageProps) {
    const room = use(RoomAbove);
    // At a large text size the message starts at the top, and what can be tapped comes before
    // the long text: else nobody knows that there is a button (MIP-4358).
    const large = useLargeText();
    const first = large && !!children;
    const above = large ? 0 : room;
    return (
        <View
            style={{
                flex: 1,
                alignItems: "center",
                gap: spacing.sm,
                padding: spacing.lg,
                paddingTop: spacing.lg + above,
            }}
        >
            <View style={{ flexGrow: 1 }} />
            {icon && !first ? (
                <SymbolView name={icon} tintColor={colors.textTertiary} size={52} />
            ) : null}
            <ThemedText
                variant="headline"
                accessibilityRole="header"
                style={{ textAlign: "center" }}
            >
                {title}
            </ThemedText>
            {first ? children : null}
            {body ? (
                <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                    {body}
                </ThemedText>
            ) : null}
            {first ? null : children}
            <View style={{ flexGrow: 2 }} />
        </View>
    );
}

/**
 * A whole screen that only has something to say: empty, not found, failed. It scrolls, so very
 * large text never pushes a button out of reach.
 */
export function MessageView({
    onLayout,
    onSheet,
    ...message
}: MessageProps & {
    onLayout?: () => void;
    /** A sheet stands out from the screen under it, also in the dark. */
    onSheet?: boolean;
}) {
    const size = useSize(onLayout);
    return (
        <ScrollView
            {...size}
            contentInsetAdjustmentBehavior="automatic"
            style={{ backgroundColor: onSheet ? colors.raised : colors.background }}
        >
            <EmptyPlace>
                <Message {...message} />
            </EmptyPlace>
        </ScrollView>
    );
}
