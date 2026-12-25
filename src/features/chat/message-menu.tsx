import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useEffect, useRef } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";
import { format } from "@shared/format";
import type { Message } from "@shared/messages";
import { groupReactions } from "@shared/reactions";

import { type Me, MessageRow } from "./message-row";

const QUICK = ["👍", "🎉", "❤️", "👀", "🙏"];
/** Longer than the menu needs to fade away. */
const GONE_MS = Platform.OS === "ios" ? 700 : 0;

export interface MenuItem {
    title: string;
    icon: SymbolViewProps["name"];
    run: () => void;
    destructive?: boolean;
    /** A line above it. */
    apart?: boolean;
}

const card = {
    backgroundColor: colors.raised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.separator,
    borderCurve: "continuous",
} as const;

/** What can be done with one message, over the chat it is in. */
export function MessageMenu({
    message,
    me,
    times,
    items,
    onReact,
    onClose,
}: {
    /** Null while it is closed. */
    message: Message | null;
    me: Me;
    times: Times;
    items: MenuItem[];
    onReact: (message: Message, emoji: string) => void;
    onClose: () => void;
}) {
    const t = useMessages();
    const insets = useSafeAreaInsets();
    /** Another sheet can only come up when this one is gone. */
    const next = useRef<(() => void) | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);
    const runNext = () => {
        clearTimeout(timer.current);
        const run = next.current;
        next.current = null;
        run?.();
    };
    const close = (then?: () => void) => {
        next.current = then ?? null;
        onClose();
        // Only iOS tells when it is gone, and what was chosen must happen in any case.
        if (then) timer.current = setTimeout(runNext, GONE_MS);
    };
    const mine = new Set(
        message
            ? groupReactions(message, me.userId).flatMap((one) => (one.mine ? one.emoji : []))
            : []
    );
    return (
        <Modal
            visible={message !== null}
            transparent
            animationType="fade"
            onRequestClose={() => close()}
            onDismiss={runNext}
        >
            <View
                accessibilityViewIsModal
                onAccessibilityEscape={() => close()}
                style={{ flex: 1 }}
            >
                <View
                    pointerEvents="none"
                    style={[
                        StyleSheet.absoluteFill,
                        { backgroundColor: colors.background, opacity: 0.86 },
                    ]}
                />
                <ScrollView
                    alwaysBounceVertical={false}
                    // Otherwise, with a keyboard up, the first tap only puts it away.
                    keyboardShouldPersistTaps="always"
                    contentContainerStyle={{
                        flexGrow: 1,
                        justifyContent: "center",
                        alignItems: "flex-start",
                        gap: 10,
                        paddingHorizontal: 12,
                        paddingTop: insets.top + spacing.sm,
                        paddingBottom: insets.bottom + spacing.sm,
                    }}
                >
                    {/* A tap beside the cards closes the menu. It is in the list, behind the
                        cards: a list takes every touch over it, so nothing under it gets one. */}
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t.chat.close}
                        onPress={() => close()}
                        style={StyleSheet.absoluteFill}
                    />
                    {message ? (
                        <>
                            <View
                                style={[
                                    card,
                                    {
                                        flexDirection: "row",
                                        borderRadius: 26,
                                        paddingHorizontal: 6,
                                    },
                                ]}
                            >
                                {QUICK.map((emoji) => (
                                    <Pressable
                                        key={emoji}
                                        accessibilityRole="button"
                                        accessibilityLabel={format(t.chat.react, { emoji })}
                                        accessibilityState={{ selected: mine.has(emoji) }}
                                        onPress={() => {
                                            onReact(message, emoji);
                                            close();
                                        }}
                                        style={({ pressed }) => ({
                                            width: 48,
                                            height: 52,
                                            alignItems: "center",
                                            justifyContent: "center",
                                            opacity: pressed ? 0.5 : 1,
                                        })}
                                    >
                                        <View
                                            style={{
                                                width: MIN_TOUCH,
                                                height: MIN_TOUCH,
                                                borderRadius: radius.full,
                                                alignItems: "center",
                                                justifyContent: "center",
                                                backgroundColor: mine.has(emoji)
                                                    ? colors.accentSubtle
                                                    : undefined,
                                            }}
                                        >
                                            {/* Its button has a fixed size, so it has too. */}
                                            <ThemedText
                                                allowFontScaling={false}
                                                style={{ fontSize: 25, lineHeight: 32 }}
                                            >
                                                {emoji}
                                            </ThemedText>
                                        </View>
                                    </Pressable>
                                ))}
                            </View>
                            <View
                                pointerEvents="none"
                                style={[
                                    card,
                                    {
                                        alignSelf: "stretch",
                                        maxHeight: 200,
                                        overflow: "hidden",
                                        borderRadius: 20,
                                        paddingVertical: 5,
                                    },
                                ]}
                            >
                                <MessageRow
                                    item={message}
                                    me={me}
                                    times={times}
                                    day={null}
                                    isNew={false}
                                    offline={false}
                                    bare
                                />
                            </View>
                            <View
                                accessibilityRole="menu"
                                style={[
                                    card,
                                    {
                                        minWidth: 266,
                                        maxWidth: "100%",
                                        borderRadius: 26,
                                        paddingVertical: spacing.sm,
                                    },
                                ]}
                            >
                                {items.map((item) => (
                                    <Row key={item.title} {...item} run={() => close(item.run)} />
                                ))}
                            </View>
                        </>
                    ) : null}
                </ScrollView>
            </View>
        </Modal>
    );
}

function Row({ title, icon, run, destructive, apart }: MenuItem) {
    const color = destructive ? colors.danger : colors.text;
    return (
        <>
            {apart ? (
                <View
                    style={{
                        height: StyleSheet.hairlineWidth,
                        marginVertical: 6,
                        marginHorizontal: 20,
                        backgroundColor: colors.separator,
                    }}
                />
            ) : null}
            <Pressable
                accessibilityRole="menuitem"
                accessibilityLabel={title}
                onPress={run}
                style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 14,
                    minHeight: MIN_TOUCH,
                    paddingHorizontal: 20,
                    paddingVertical: spacing.sm,
                    backgroundColor: pressed ? colors.fill : undefined,
                })}
            >
                <SymbolView name={icon} tintColor={color} size={21} />
                <ThemedText style={{ flexShrink: 1, color }}>{title}</ThemedText>
            </Pressable>
        </>
    );
}
