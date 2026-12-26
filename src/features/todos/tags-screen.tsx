/** The person's tags for to-dos. A tap on one changes it. */
import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import { ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Message } from "@/components/message-view";
import { CardRow, placeOf, ROW_START } from "@/components/rows";
import { SheetClose } from "@/components/sheet-close";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { markScreenOpened } from "@/platform/simulator-check";
import { colors, spacing, useIconScale } from "@/theme";

import { NotLoaded } from "./not-loaded";
import { TagDot } from "./use-todo-acts";
import { useTodos } from "./use-todos";

const DOT = 14;
const GAP = 12;

export function TagsScreen() {
    const t = useMessages();
    const words = t.todoSetup.tags;
    const router = useRouter();
    const scale = useIconScale();
    const insets = useSafeAreaInsets();
    const { tags, status } = useTodos(true);
    const shown = status === "ready" || tags.length > 0;
    useEffect(() => {
        if (shown) markScreenOpened("todo-tags");
    }, [shown]);
    const add = () => router.push("/todo-tag");
    return (
        <>
            <SheetClose />
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button icon="plus" accessibilityLabel={words.new} onPress={add} />
            </Stack.Toolbar>
            {tags.length ? (
                <ScrollView
                    contentInsetAdjustmentBehavior="automatic"
                    style={{ backgroundColor: colors.grouped }}
                    contentContainerStyle={{
                        paddingTop: spacing.md,
                        paddingBottom: insets.bottom + spacing.md,
                    }}
                >
                    {tags.map((tag, index) => (
                        <CardRow
                            key={tag.id}
                            {...placeOf(index, tags.length)}
                            indent={DOT * scale + GAP}
                            label={tag.name}
                            onPress={() => router.push(`/todo-tag?id=${tag.id}`)}
                            style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: GAP,
                                minHeight: 52,
                                paddingVertical: spacing.sm,
                            }}
                        >
                            <TagDot color={tag.color} size={DOT * scale} />
                            <ThemedText style={{ flex: 1 }}>{tag.name}</ThemedText>
                            <SymbolView
                                name="chevron.forward"
                                size={13 * scale}
                                tintColor={colors.textTertiary}
                            />
                        </CardRow>
                    ))}
                    <ThemedText
                        variant="footnote"
                        style={{
                            paddingTop: spacing.sm,
                            paddingHorizontal: spacing.md + ROW_START,
                        }}
                    >
                        {words.private}
                    </ThemedText>
                </ScrollView>
            ) : shown ? (
                <Message icon="tag" title={words.none} body={words.private}>
                    <Button variant="primary" title={words.new} onPress={add} />
                </Message>
            ) : (
                <NotLoaded status={status} />
            )}
        </>
    );
}
