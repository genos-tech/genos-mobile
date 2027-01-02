import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { FlatList, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Heading } from "@/components/heading";
import { CardRow, type Place, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, spacing, useIconScale } from "@/theme";

import { currentPick, type PickOption } from "./pick";

/** From this many options on, a list that can be searched has its field. People always do. */
const SEARCH_FROM = 9;

type Row = { heading: string; count: number } | { option: PickOption; place: Place };

/** Each run of one part is a card, under its heading. */
function rowsOf(options: PickOption[]): Row[] {
    const rows: Row[] = [];
    for (let from = 0; from < options.length; ) {
        const { part } = options[from]!;
        let to = from + 1;
        while (to < options.length && options[to]!.part === part) to += 1;
        const card = options.slice(from, to);
        if (part !== undefined) rows.push({ heading: part, count: card.length });
        rows.push(...card.map((option, at) => ({ option, place: placeOf(at, card.length) })));
        from = to;
    }
    return rows;
}

export function PickScreen() {
    const t = useMessages();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const scale = useIconScale();
    /** The one this sheet came up for, also if something else is asked for while it goes. */
    const [request] = useState(currentPick);
    const [query, setQuery] = useState("");
    /** One tap counts, also while the sheet is still on its way down. */
    const picked = useRef(false);
    /** Where several can be ticked: what is ticked now. */
    const [ticked, setTicked] = useState(
        () => new Set(request?.options.filter((one) => one.selected).map((one) => one.key))
    );

    // Opened by itself, with nothing asked: there is nothing to show.
    useEffect(() => {
        if (!request) router.back();
    }, [request, router]);
    if (!request) return null;

    const wanted = query.trim().toLocaleLowerCase();
    const shown = request.options.filter(({ name }) => name.toLocaleLowerCase().includes(wanted));
    const isOn = (option: PickOption) =>
        request.multiple ? ticked.has(option.key) : !!option.selected;
    const pick = (option: PickOption) => {
        if (request.multiple && !(option.leaves && !ticked.has(option.key))) {
            const next = new Set(ticked);
            if (!next.delete(option.key)) next.add(option.key);
            setTicked(next);
            request.onPick(option.key);
            return;
        }
        if (picked.current) return;
        picked.current = true;
        router.back();
        if (request.multiple || !option.selected) request.onPick(option.key);
    };
    return (
        <>
            <Stack.Screen options={{ title: request.title }} />
            <Stack.Toolbar placement="left">
                <Stack.Toolbar.Button
                    icon="xmark"
                    accessibilityLabel={t.chat.close}
                    onPress={() => router.back()}
                />
            </Stack.Toolbar>
            {request.search && (request.people || request.options.length >= SEARCH_FROM) ? (
                <Stack.SearchBar
                    placeholder={request.search}
                    placement="stacked"
                    hideWhenScrolling={false}
                    autoCapitalize="none"
                    onChangeText={(event) => setQuery(event.nativeEvent.text)}
                    onCancelButtonPress={() => setQuery("")}
                />
            ) : null}
            <FlatList
                data={rowsOf(shown)}
                keyExtractor={(row) => ("heading" in row ? `part ${row.heading}` : row.option.key)}
                contentInsetAdjustmentBehavior="automatic"
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{
                    paddingTop: spacing.sm,
                    paddingBottom: insets.bottom + spacing.md,
                }}
                renderItem={({ item }) =>
                    "heading" in item ? (
                        <Heading text={item.heading} count={item.count} />
                    ) : (
                        <CardRow
                            {...item.place}
                            onSheet
                            label={item.option.name}
                            selected={isOn(item.option)}
                            onPress={() => pick(item.option)}
                            style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: spacing.sm,
                                minHeight: 52,
                                paddingVertical: spacing.sm,
                            }}
                        >
                            <View style={{ flex: 1, alignItems: "flex-start" }}>
                                {item.option.shown}
                            </View>
                            {/* The room stays without the tick, so long names break alike. */}
                            <View style={{ width: 20 * scale, alignItems: "center" }}>
                                {isOn(item.option) ? (
                                    <SymbolView
                                        name="checkmark"
                                        weight="semibold"
                                        tintColor={colors.accentText}
                                        size={17 * scale}
                                    />
                                ) : null}
                            </View>
                        </CardRow>
                    )
                }
                ListEmptyComponent={
                    wanted || request.none ? (
                        <ThemedText
                            variant="secondary"
                            style={{ textAlign: "center", padding: spacing.lg }}
                        >
                            {!wanted
                                ? request.none
                                : request.people
                                  ? t.newChat.noPeople
                                  : t.tasks.nothing}
                        </ThemedText>
                    ) : undefined
                }
            />
        </>
    );
}
