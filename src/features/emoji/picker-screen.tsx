import { useRouter } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ComponentRef, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    FlatList,
    type NativeScrollEvent,
    type NativeSyntheticEvent,
    Pressable,
    ScrollView,
    TextInput,
    useWindowDimensions,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { choose } from "@/platform/choose";
import { haptics } from "@/platform/haptics";
import { markScreenOpened } from "@/platform/simulator-check";
import { colors, MIN_TOUCH, radius, spacing, type } from "@/theme";
import { type Choice, nameOf, searchEmoji, type Section, teamChoices } from "@shared/emoji";

import { EmojiGlyph } from "./glyph";
import { allEmoji } from "./list";
import { answerEmoji } from "./pick";
import { useEmoji } from "./use-emoji";

const ROW = 48;
const GLYPH = 30;
const SIDE = spacing.sm;
/** Larger than this, the words of the search field and the titles push the emoji off the sheet. */
const MOST_SCALE = 1.4;

type Id = "recent" | "team" | (string & {});
type Row = { key: string } & ({ title: string } | { choices: Choice[] });

const ICONS: Record<string, SymbolViewProps["name"]> = {
    recent: "clock",
    team: "person.2",
    people: "face.smiling",
    nature: "pawprint",
    foods: "fork.knife",
    activity: "soccerball",
    places: "car",
    objects: "lightbulb",
    symbols: "number",
    flags: "flag",
};

/** Every emoji and the team's own, to react with or to put into a text. */
export function PickerScreen() {
    const t = useMessages().emoji;
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { width, fontScale } = useWindowDimensions();
    const cancel = useMessages().chat.cancel;
    const state = useDataState();
    const emoji = state.status === "ready" ? state.data.emoji : null;
    const { team, recent } = useEmoji();
    const [query, setQuery] = useState("");
    const [at, setAt] = useState<Id | null>(null);
    const list = useRef<FlatList<Row>>(null);
    const tabs = useRef<ComponentRef<typeof ScrollView>>(null);

    useEffect(() => {
        markScreenOpened("emoji");
        void emoji?.refresh();
        // Also when it is swiped away.
        return () => answerEmoji(null);
    }, [emoji]);

    const columns = Math.max(1, Math.floor((width - 2 * SIDE) / MIN_TOUCH));
    const cell = (width - 2 * SIDE) / columns;
    const header = Math.round(20 * Math.min(fontScale, MOST_SCALE)) + spacing.md;

    /** As they were when it came up: a choice must not move the others under the finger. */
    const [first] = useState(() => recent);
    const sections = useMemo(() => {
        const own = teamChoices(team);
        const listedOnes = allEmoji();
        const every = own.concat(listedOnes.flatMap((section) => section.choices));
        const byValue = new Map(every.map((choice) => [choice.value, choice]));
        const used = first.flatMap<Choice>(
            // A skin colour that was chosen is not in the list by itself.
            (value) => byValue.get(value) ?? (nameOf(value) ? [] : [{ value, words: [] }])
        );
        return [
            { id: "recent", choices: used },
            { id: "team", choices: own },
            ...listedOnes,
        ].filter((section): section is Section => section.choices.length > 0);
    }, [team, first]);

    const found = useMemo(() => searchEmoji(sections, query), [sections, query]);
    const searching = query.trim() !== "";

    const { rows, offsets, starts } = useMemo(() => {
        const rows: Row[] = [];
        const offsets: number[] = [];
        const starts: { id: Id; offset: number }[] = [];
        let offset = 0;
        const add = (row: Row, height: number) => {
            rows.push(row);
            offsets.push(offset);
            offset += height;
        };
        const grid = (id: string, choices: Choice[]) => {
            for (let from = 0; from < choices.length; from += columns) {
                add({ key: `${id}-${from}`, choices: choices.slice(from, from + columns) }, ROW);
            }
        };
        if (searching) grid("found", found);
        else {
            for (const { id, choices } of sections) {
                starts.push({ id, offset });
                add({ key: id, title: (t as Record<string, string>)[id] ?? id }, header);
                grid(id, choices);
            }
        }
        return { rows, offsets, starts };
    }, [searching, found, sections, columns, header, t]);

    const pick = useCallback(
        (value: string) => {
            haptics.selection();
            emoji?.used(value);
            answerEmoji(value);
            router.back();
        },
        [emoji, router]
    );
    const tones = useCallback(
        (choice: Choice) =>
            choose(
                t.tones,
                (choice.tones ?? []).map((value) => ({ title: value, run: () => pick(value) })),
                cancel
            ),
        [t, pick, cancel]
    );

    const current = at ?? sections[0]?.id;
    const scrolled = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
        const top = nativeEvent.contentOffset.y + 1;
        let id = starts[0]?.id;
        for (const start of starts) if (start.offset <= top) id = start.id;
        if (id && id !== current) setAt(id);
    };
    useEffect(() => {
        const index = sections.findIndex((section) => section.id === current);
        tabs.current?.scrollTo({ x: Math.max(0, (index - 3) * MIN_TOUCH), animated: true });
    }, [current, sections]);

    // The native sheet sizes the list itself. It wants one header, which must not be flattened
    // away, and then the list: with a third sibling it stretches the wrong view over the search.
    return (
        <>
            <View collapsable={false} style={{ paddingTop: spacing.lg }}>
                <View style={{ paddingHorizontal: spacing.md }}>
                    <View
                        style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: spacing.sm,
                            paddingStart: 12,
                            borderRadius: radius.card,
                            borderCurve: "continuous",
                            backgroundColor: colors.sheetFill,
                        }}
                    >
                        <SymbolView
                            name="magnifyingglass"
                            tintColor={colors.textSecondary}
                            size={17}
                        />
                        <TextInput
                            value={query}
                            onChangeText={(next) => {
                                setQuery(next);
                                list.current?.scrollToOffset({ offset: 0, animated: false });
                            }}
                            placeholder={t.search}
                            placeholderTextColor={colors.textSecondary}
                            accessibilityLabel={t.search}
                            selectionColor={colors.accent}
                            autoCorrect={false}
                            autoCapitalize="none"
                            returnKeyType="search"
                            maxFontSizeMultiplier={MOST_SCALE}
                            style={[type.body.style, { flex: 1, minHeight: MIN_TOUCH }]}
                        />
                        {query ? (
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={t.clear}
                                onPress={() => setQuery("")}
                                style={{
                                    width: MIN_TOUCH,
                                    height: MIN_TOUCH,
                                    alignItems: "center",
                                    justifyContent: "center",
                                }}
                            >
                                <SymbolView
                                    name="xmark.circle.fill"
                                    tintColor={colors.textTertiary}
                                    size={18}
                                />
                            </Pressable>
                        ) : null}
                    </View>
                </View>
                {searching ? null : (
                    <ScrollView
                        ref={tabs}
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="always"
                        style={{ flexGrow: 0, paddingTop: spacing.xs }}
                        contentContainerStyle={{ paddingHorizontal: SIDE }}
                    >
                        {sections.map(({ id }) => (
                            <Pressable
                                key={id}
                                accessibilityRole="tab"
                                accessibilityLabel={(t as Record<string, string>)[id] ?? id}
                                accessibilityState={{ selected: id === current }}
                                onPress={() => {
                                    setAt(id);
                                    const start = starts.find((one) => one.id === id);
                                    list.current?.scrollToOffset({
                                        offset: start?.offset ?? 0,
                                        animated: false,
                                    });
                                }}
                                style={{
                                    width: MIN_TOUCH,
                                    height: MIN_TOUCH,
                                    alignItems: "center",
                                    justifyContent: "center",
                                }}
                            >
                                <View
                                    style={{
                                        width: 36,
                                        height: 36,
                                        borderRadius: radius.full,
                                        alignItems: "center",
                                        justifyContent: "center",
                                        backgroundColor:
                                            id === current ? colors.accentSubtle : undefined,
                                    }}
                                >
                                    <SymbolView
                                        name={ICONS[id] ?? "face.smiling"}
                                        tintColor={
                                            id === current
                                                ? colors.accentText
                                                : colors.textSecondary
                                        }
                                        size={20}
                                    />
                                </View>
                            </Pressable>
                        ))}
                    </ScrollView>
                )}
            </View>
            <FlatList
                ref={list}
                data={rows}
                keyExtractor={(row) => row.key}
                getItemLayout={(_, index) => ({
                    index,
                    offset: offsets[index] ?? 0,
                    length: (offsets[index + 1] ?? (offsets[index] ?? 0) + ROW) - offsets[index]!,
                })}
                initialNumToRender={12}
                windowSize={5}
                onScroll={searching ? undefined : scrolled}
                scrollEventThrottle={32}
                keyboardShouldPersistTaps="always"
                keyboardDismissMode="on-drag"
                contentContainerStyle={{
                    paddingHorizontal: SIDE,
                    paddingBottom: insets.bottom + spacing.md,
                }}
                ListEmptyComponent={
                    <ThemedText
                        variant="secondary"
                        style={{ textAlign: "center", paddingTop: spacing.lg }}
                    >
                        {t.none}
                    </ThemedText>
                }
                renderItem={({ item }) =>
                    "title" in item ? (
                        <View
                            style={{
                                height: header,
                                justifyContent: "flex-end",
                                paddingHorizontal: spacing.sm,
                                paddingBottom: spacing.xs,
                            }}
                        >
                            <ThemedText
                                variant="footnote"
                                accessibilityRole="header"
                                numberOfLines={1}
                                maxFontSizeMultiplier={MOST_SCALE}
                                style={{ fontWeight: "600" }}
                            >
                                {item.title}
                            </ThemedText>
                        </View>
                    ) : (
                        <Cells
                            choices={item.choices}
                            cell={cell}
                            tonesName={t.tones}
                            onPick={pick}
                            onTones={tones}
                        />
                    )
                }
            />
        </>
    );
}

/** One row of the grid. A character keeps its size: the cells cannot grow with the text. */
const Cells = memo(function Cells({
    choices,
    cell,
    tonesName,
    onPick,
    onTones,
}: {
    choices: Choice[];
    cell: number;
    tonesName: string;
    onPick: (value: string) => void;
    onTones: (choice: Choice) => void;
}) {
    return (
        <View style={{ flexDirection: "row", height: ROW }}>
            {choices.map((choice) => {
                const name = nameOf(choice.value);
                return (
                    <Pressable
                        key={choice.value}
                        accessibilityRole="button"
                        // VoiceOver knows the name of a character in the person's language.
                        accessibilityLabel={name ? name.replace(/_/g, " ") : choice.value}
                        accessibilityActions={
                            choice.tones ? [{ name: "tones", label: tonesName }] : undefined
                        }
                        onAccessibilityAction={() => onTones(choice)}
                        onPress={() => onPick(choice.value)}
                        onLongPress={choice.tones ? () => onTones(choice) : undefined}
                        style={({ pressed }) => ({
                            width: cell,
                            height: ROW,
                            alignItems: "center",
                            justifyContent: "center",
                            borderRadius: radius.card,
                            backgroundColor: pressed ? colors.fill2 : undefined,
                        })}
                    >
                        <EmojiGlyph value={choice.value} size={GLYPH} scaled={false} />
                    </Pressable>
                );
            })}
        </View>
    );
});
