import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar } from "@/components/avatar";
import { ThemedText } from "@/components/themed-text";
import { useDataState } from "@/features/data/data";
import { openPersonUnder } from "@/features/people/open-person";
import { useBlockedIds } from "@/features/safety/use-safety";
import { useTasks } from "@/features/tasks/use-tasks";
import { useMessages } from "@/i18n";
import { markScreenOpened } from "@/platform/simulator-check";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";
import { format } from "@shared/format";
import { type Reaction, reactionsOf } from "@shared/reactions";

import { EmojiGlyph } from "./glyph";

/** The sheet is as high as what it holds, up to half the screen; then it scrolls. */
function detentsFor(height: number, room: number): number[] {
    const part = Math.ceil((100 * height) / room) / 100;
    return part < 0.5 ? [Math.max(0.2, part)] : [0.5, 1];
}

/** What the reactions are on: a message of a chat, or a comment of a task. */
export type Reacted = { messageId: string } | { taskId: string; commentId: number };

/** The reactions of a comment as the task's page has them now, or null for a message. */
function useCommentReactions(of: Reacted): Reaction[] | null {
    const tasks = useTasks();
    const key = "taskId" in of ? (`task:${of.taskId}` as const) : null;
    const page = useSyncExternalStore(tasks?.subscribe ?? never, () =>
        key && tasks ? tasks.get(key).value : null
    );
    if (!("commentId" in of) || !page) return null;
    return page.comments.find((one) => one.id === of.commentId)?.reactions ?? [];
}

const never = () => () => {};

/** The reactions of one message as they are on the device now. */
function useMessageReactions(messageId: string | null): Reaction[] | null {
    const state = useDataState();
    const store = state.status === "ready" ? state.data.store : null;
    const [reactions, setReactions] = useState<Reaction[] | null>(null);
    useEffect(() => {
        if (!store || messageId === null) return;
        let here = true;
        const read = () =>
            void store.byIds([messageId]).then(([message]) => {
                if (here) setReactions(message ? reactionsOf(message) : []);
            });
        read();
        const stop = store.onChange(read);
        return () => {
            here = false;
            stop();
        };
    }, [store, messageId]);
    return reactions;
}

/** Who reacted to a message, all together or one emoji at a time. */
export function WhoScreen({ of, emoji }: { of: Reacted; emoji?: string }) {
    const t = useMessages();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const window = useWindowDimensions();
    const [height, setHeight] = useState<number | null>(null);
    const state = useDataState();
    const me = state.status === "ready" ? state.data.userId : null;
    const onMessage = useMessageReactions("messageId" in of ? of.messageId : null);
    const onComment = useCommentReactions(of);
    const blocked = useBlockedIds();
    const reactions =
        (onComment ?? onMessage)?.filter(({ user }) => !blocked.has(user?.userId ?? "")) ?? null;
    const [wanted, setWanted] = useState<string | null>(emoji ?? null);
    const read = reactions !== null;
    useEffect(() => {
        if (read) markScreenOpened("reactions");
    }, [read]);

    const counts = new Map<string, number>();
    for (const one of reactions ?? []) counts.set(one.emoji, (counts.get(one.emoji) ?? 0) + 1);
    // The last one of the chosen kind can be taken back while the sheet is open.
    const shown = wanted !== null && counts.has(wanted) ? wanted : null;
    const people = new Map<
        string,
        { userId?: string; name: string; mine: boolean; emoji: string[] }
    >();
    for (const { id, emoji: kind, user } of reactions ?? []) {
        if (shown !== null && kind !== shown) continue;
        const key = user?.userId ?? id;
        const person = people.get(key) ?? {
            userId: user?.userId,
            name: user?.userName || t.chat.someone,
            mine: !!me && user?.userId === me,
            emoji: [],
        };
        person.emoji.push(kind);
        people.set(key, person);
    }
    const filters: [string | null, number][] = [
        [null, reactions?.length ?? 0],
        ...counts.entries(),
    ];

    // Drawn beside the list, not around it: the sheet takes the list as its whole content.
    return (
        <>
            {height === null ? null : (
                <Stack.Screen
                    options={{
                        sheetAllowedDetents: detentsFor(
                            height,
                            window.height - insets.top - insets.bottom
                        ),
                    }}
                />
            )}
            <ScrollView
                onContentSizeChange={(_, next) => reactions && setHeight(next)}
                contentContainerStyle={{
                    gap: spacing.sm,
                    paddingTop: 18,
                    paddingBottom: insets.bottom + spacing.md,
                }}
            >
                <View
                    style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 12,
                        paddingHorizontal: spacing.md,
                    }}
                >
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t.chat.close}
                        onPress={() => router.back()}
                        style={({ pressed }) => ({
                            width: MIN_TOUCH,
                            height: MIN_TOUCH,
                            borderRadius: radius.full,
                            alignItems: "center",
                            justifyContent: "center",
                            backgroundColor: colors.sheetFill,
                            opacity: pressed ? 0.6 : 1,
                        })}
                    >
                        <SymbolView
                            name="xmark"
                            weight="semibold"
                            tintColor={colors.text}
                            size={16}
                        />
                    </Pressable>
                    <ThemedText
                        variant="headline"
                        accessibilityRole="header"
                        style={{ flexShrink: 1 }}
                    >
                        {t.reactions.title}
                    </ThemedText>
                </View>
                {reactions && !reactions.length ? (
                    <ThemedText
                        variant="secondary"
                        style={{ textAlign: "center", paddingTop: spacing.lg }}
                    >
                        {t.reactions.none}
                    </ThemedText>
                ) : (
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: spacing.sm, paddingHorizontal: spacing.md }}
                    >
                        {filters.map(([kind, count]) => {
                            const selected = kind === shown;
                            return (
                                <Pressable
                                    key={kind ?? ""}
                                    accessibilityRole="tab"
                                    accessibilityLabel={format(t.reactions.one, {
                                        emoji: kind ?? t.reactions.all,
                                        count,
                                    })}
                                    accessibilityState={{ selected }}
                                    onPress={() => setWanted(kind)}
                                    style={({ pressed }) => ({
                                        flexDirection: "row",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        gap: 6,
                                        minHeight: MIN_TOUCH,
                                        minWidth: MIN_TOUCH,
                                        paddingHorizontal: 14,
                                        borderRadius: radius.full,
                                        backgroundColor: selected
                                            ? colors.accentSubtle
                                            : colors.sheetFill,
                                        opacity: pressed ? 0.6 : 1,
                                    })}
                                >
                                    {kind === null ? (
                                        <ThemedText
                                            variant="secondary"
                                            style={{ color: colors.text }}
                                        >
                                            {t.reactions.all}
                                        </ThemedText>
                                    ) : (
                                        <EmojiGlyph value={kind} size={18} />
                                    )}
                                    <ThemedText
                                        variant="secondary"
                                        style={{
                                            fontWeight: "600",
                                            fontVariant: ["tabular-nums"],
                                            color: selected
                                                ? colors.accentText
                                                : colors.textSecondary,
                                        }}
                                    >
                                        {count}
                                    </ThemedText>
                                </Pressable>
                            );
                        })}
                    </ScrollView>
                )}
                <View>
                    {[...people].map(([key, person]) => (
                        <Pressable
                            key={key}
                            accessibilityRole="button"
                            disabled={!person.userId}
                            onPress={() => openPersonUnder(person.userId!, person.name)}
                            accessibilityLabel={[
                                person.mine ? `${person.name} (${t.reactions.you})` : person.name,
                                ...person.emoji,
                            ].join(", ")}
                            style={({ pressed }) => ({
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 12,
                                minHeight: 52,
                                paddingHorizontal: spacing.md,
                                paddingVertical: spacing.sm,
                                backgroundColor: pressed ? colors.fill2 : undefined,
                            })}
                        >
                            <Avatar name={person.name} size={32} userId={person.userId} />
                            <View style={{ flex: 1 }}>
                                <ThemedText>{person.name}</ThemedText>
                                {person.mine ? (
                                    <ThemedText variant="footnote">{t.reactions.you}</ThemedText>
                                ) : null}
                            </View>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                                {person.emoji.map((kind) => (
                                    <EmojiGlyph key={kind} value={kind} size={20} />
                                ))}
                            </View>
                        </Pressable>
                    ))}
                </View>
            </ScrollView>
        </>
    );
}
