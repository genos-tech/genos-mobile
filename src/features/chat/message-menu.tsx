import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ReactNode, useEffect, useRef } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { EmojiGlyph } from "@/features/emoji/glyph";
import { useEmoji } from "@/features/emoji/use-emoji";
import { useMessages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";
import { nameOf } from "@shared/emoji";
import { format } from "@shared/format";
import type { Message } from "@shared/messages";
import { groupReactions } from "@shared/reactions";

import { type Me, MessageRow } from "./message-row";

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
    onMore,
    onClose,
}: {
    /** Null while it is closed. */
    message: Message | null;
    me: Me;
    times: Times;
    items: MenuItem[];
    onReact: (message: Message, emoji: string) => void;
    /** Any other emoji. */
    onMore: (message: Message) => void;
    onClose: () => void;
}) {
    const t = useMessages();
    const insets = useSafeAreaInsets();
    const { quick } = useEmoji();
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
                                {quick.map((emoji) => (
                                    <Quick
                                        key={emoji}
                                        label={format(t.chat.react, {
                                            emoji: nameOf(emoji) ?? emoji,
                                        })}
                                        selected={mine.has(emoji)}
                                        onPress={() => {
                                            onReact(message, emoji);
                                            close();
                                        }}
                                    >
                                        {/* Its button has a fixed size, so it has too. */}
                                        <EmojiGlyph value={emoji} size={25} scaled={false} />
                                    </Quick>
                                ))}
                                <Quick
                                    label={t.emoji.more}
                                    onPress={() => close(() => onMore(message))}
                                >
                                    <View
                                        style={{
                                            width: 34,
                                            height: 34,
                                            borderRadius: radius.full,
                                            alignItems: "center",
                                            justifyContent: "center",
                                            backgroundColor: colors.fill,
                                        }}
                                    >
                                        <SymbolView
                                            name="plus"
                                            weight="semibold"
                                            tintColor={colors.textSecondary}
                                            size={18}
                                        />
                                    </View>
                                </Quick>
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

/** One of the row above the menu. */
function Quick({
    label,
    selected,
    onPress,
    children,
}: {
    label: string;
    selected?: boolean;
    onPress: () => void;
    children: ReactNode;
}) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={selected === undefined ? undefined : { selected }}
            onPress={onPress}
            style={({ pressed }) => ({
                width: 46,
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
                    backgroundColor: selected ? colors.accentSubtle : undefined,
                }}
            >
                {children}
            </View>
        </Pressable>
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
