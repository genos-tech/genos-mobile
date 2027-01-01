import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { FlatList, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, spacing, useIconScale } from "@/theme";

import { currentPick, type PickOption } from "./pick";

/** From this many options on, a list that can be searched has its field. */
const SEARCH_FROM = 9;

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
    // Where the list has a second part, each part is a card of its own.
    const second = shown.findIndex((one) => one.startsPart);
    const place = (index: number) =>
        second <= 0
            ? placeOf(index, shown.length)
            : index < second
              ? placeOf(index, second)
              : placeOf(index - second, shown.length - second);
    const isOn = (option: PickOption) =>
        request.multiple ? ticked.has(option.key) : !!option.selected;
    const pick = (option: PickOption) => {
        if (request.multiple) {
            const next = new Set(ticked);
            if (!next.delete(option.key)) next.add(option.key);
            setTicked(next);
            request.onPick(option.key);
            return;
        }
        if (picked.current) return;
        picked.current = true;
        router.back();
        if (!option.selected) request.onPick(option.key);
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
            {request.search && request.options.length >= SEARCH_FROM ? (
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
                data={shown}
                keyExtractor={({ key }) => key}
                contentInsetAdjustmentBehavior="automatic"
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{
                    paddingTop: spacing.sm,
                    paddingBottom: insets.bottom + spacing.md,
                }}
                renderItem={({ item, index }) => (
                    <CardRow
                        {...place(index)}
                        onSheet
                        label={item.name}
                        selected={isOn(item)}
                        onPress={() => pick(item)}
                        style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: spacing.sm,
                            minHeight: 52,
                            paddingVertical: spacing.sm,
                            ...(second > 0 && index === second && { marginTop: spacing.md }),
                        }}
                    >
                        <View style={{ flex: 1, alignItems: "flex-start" }}>{item.shown}</View>
                        {/* The room stays without the tick, so long names break alike. */}
                        <View style={{ width: 20 * scale, alignItems: "center" }}>
                            {isOn(item) ? (
                                <SymbolView
                                    name="checkmark"
                                    weight="semibold"
                                    tintColor={colors.accentText}
                                    size={17 * scale}
                                />
                            ) : null}
                        </View>
                    </CardRow>
                )}
                ListEmptyComponent={
                    wanted || request.none ? (
                        <ThemedText
                            variant="secondary"
                            style={{ textAlign: "center", padding: spacing.lg }}
                        >
                            {wanted ? t.newChat.noPeople : request.none}
                        </ThemedText>
                    ) : undefined
                }
            />
        </>
    );
}
