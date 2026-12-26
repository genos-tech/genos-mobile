/** The to-dos that come again, also the paused ones. A tap on one changes it. */
import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Message } from "@/components/message-view";
import { CardRow, placeOf } from "@/components/rows";
import { SheetClose } from "@/components/sheet-close";
import { ThemedText } from "@/components/themed-text";
import { noonOf } from "@/features/capture/use-capture";
import { useLanguage, useMessages } from "@/i18n";
import { dateOf, useTimes } from "@/i18n/time";
import { markScreenOpened } from "@/platform/simulator-check";
import { useToday } from "@/platform/use-today";
import { colors, spacing, useIconScale } from "@/theme";
import { format } from "@shared/format";
import { nextDue, specOf } from "@shared/repeats";
import { titleText } from "@shared/todo-list";

import { NotLoaded } from "./not-loaded";
import { ruleWords } from "./repeat-words";
import { TagDot } from "./use-todo-acts";
import { useTodos } from "./use-todos";

const ICON = 22;
const GAP = 12;

export function RepeatsScreen() {
    const t = useMessages();
    const words = t.todoSetup.repeats;
    const language = useLanguage();
    const times = useTimes();
    const today = useToday();
    const router = useRouter();
    const scale = useIconScale();
    const insets = useSafeAreaInsets();
    const { repeats, tags, status } = useTodos(true);
    const shown = status === "ready" || repeats.length > 0;
    useEffect(() => {
        if (shown) markScreenOpened("todo-repeats");
    }, [shown]);
    const add = () => router.push("/todo-repeat");
    // The paused ones last.
    const sorted = [...repeats].sort((a, b) => Number(!!a.paused) - Number(!!b.paused));
    return (
        <>
            <SheetClose />
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button icon="plus" accessibilityLabel={words.new} onPress={add} />
            </Stack.Toolbar>
            {sorted.length ? (
                <ScrollView
                    contentInsetAdjustmentBehavior="automatic"
                    style={{ backgroundColor: colors.grouped }}
                    contentContainerStyle={{
                        paddingTop: spacing.md,
                        paddingBottom: insets.bottom + spacing.md,
                    }}
                >
                    {sorted.map((repeat, index) => {
                        const title = titleText(repeat.title) || t.todos.untitled;
                        const spec = specOf(repeat.rule);
                        const next = nextDue(repeat.rule, repeat.start, dateOf(today));
                        const when = repeat.paused
                            ? words.paused
                            : next
                              ? format(words.next, { day: times.coming(noonOf(next), today) })
                              : words.ended;
                        const rule = spec ? ruleWords(t, language, spec) : "";
                        const line = [rule, when].filter(Boolean).join(" · ");
                        const tag = tags.find(({ id }) => id === repeat.tagId);
                        return (
                            <CardRow
                                key={repeat.id}
                                {...placeOf(index, sorted.length)}
                                indent={ICON * scale + GAP}
                                label={[title, line, tag?.name].filter(Boolean).join(". ")}
                                onPress={() => router.push(`/todo-repeat?id=${repeat.id}`)}
                                style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: GAP,
                                    paddingVertical: spacing.sm + 3,
                                }}
                            >
                                <View style={{ width: ICON * scale, alignItems: "center" }}>
                                    <SymbolView
                                        name={repeat.paused ? "pause.circle" : "repeat"}
                                        tintColor={
                                            repeat.paused ? colors.textTertiary : colors.accentText
                                        }
                                        size={18 * scale}
                                    />
                                </View>
                                <View style={{ flex: 1, gap: 4 }}>
                                    <ThemedText
                                        style={{
                                            color: repeat.paused
                                                ? colors.textSecondary
                                                : colors.text,
                                        }}
                                    >
                                        {title}
                                    </ThemedText>
                                    <ThemedText variant="footnote">{line}</ThemedText>
                                    {tag ? (
                                        <View
                                            style={{
                                                flexDirection: "row",
                                                alignItems: "center",
                                                gap: 4,
                                            }}
                                        >
                                            <TagDot color={tag.color} size={8 * scale} />
                                            <ThemedText
                                                variant="footnote"
                                                style={{ flexShrink: 1 }}
                                            >
                                                {tag.name}
                                            </ThemedText>
                                        </View>
                                    ) : null}
                                </View>
                                <SymbolView
                                    name="chevron.forward"
                                    size={13 * scale}
                                    tintColor={colors.textTertiary}
                                />
                            </CardRow>
                        );
                    })}
                </ScrollView>
            ) : shown ? (
                <Message icon="repeat" title={words.none} body={words.noneBody}>
                    <Button variant="primary" title={words.new} onPress={add} />
                </Message>
            ) : (
                <NotLoaded status={status} />
            )}
        </>
    );
}
