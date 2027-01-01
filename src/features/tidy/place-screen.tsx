/** The open milestones and tasks the server would take for a task, found by name or id. */
import { Stack, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { EmojiText } from "@/features/emoji/emoji-text";
import { useMessages } from "@/i18n";
import { colors, spacing } from "@/theme";
import { format } from "@shared/format";
import type { TidyPlace } from "@shared/tidy";

import { currentPlace } from "./request";
import { useTidy } from "./use-tidy";

const NOTHING: TidyPlace = { taskId: 0, displayId: "", title: "", milestone: false };

type Read = { query: string; places: TidyPlace[]; more: boolean; failed: boolean };

export function TidyPlaceScreen() {
    const t = useMessages();
    const w = t.tidy;
    const tidy = useTidy();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const [request] = useState(currentPlace);
    const [query, setQuery] = useState("");
    const [read, setRead] = useState<Read | null>(null);
    /** One tap counts, also while the sheet is still on its way down. */
    const picked = useRef(false);

    useEffect(() => {
        if (!request) router.back();
    }, [request, router]);
    useEffect(() => {
        if (!request || !tidy) return;
        let live = true;
        const timer = setTimeout(
            () =>
                void tidy.places(request.line, query).then((found) => {
                    if (!live) return;
                    setRead({
                        query,
                        places: found?.places ?? [],
                        more: found?.more ?? false,
                        failed: !found,
                    });
                }),
            query ? 250 : 0
        );
        return () => {
            live = false;
            clearTimeout(timer);
        };
    }, [tidy, request, query]);
    if (!request) return null;

    const { line, allowNone } = request;
    const rows = [...(allowNone && !query ? [NOTHING] : []), ...(read?.places ?? [])];
    const pick = (to: TidyPlace) => {
        if (picked.current) return;
        picked.current = true;
        router.back();
        void tidy?.put(line, to.taskId, `${to.displayId} ${to.title}`.trim());
    };
    const note = !read
        ? ""
        : read.failed
          ? w.placesFailed
          : !read.places.length
            ? w.placesEmpty
            : read.more
              ? w.placesMore
              : "";
    return (
        <>
            <Stack.Screen options={{ title: allowNone ? w.placesMove : w.placesChoose }} />
            <Stack.Toolbar placement="left">
                <Stack.Toolbar.Button
                    icon="xmark"
                    accessibilityLabel={t.chat.close}
                    onPress={() => router.back()}
                />
            </Stack.Toolbar>
            <Stack.SearchBar
                placeholder={w.placesSearch}
                placement="stacked"
                hideWhenScrolling={false}
                autoCapitalize="none"
                onChangeText={(event) => setQuery(event.nativeEvent.text)}
                onCancelButtonPress={() => setQuery("")}
            />
            <FlatList
                data={rows}
                keyExtractor={({ taskId }) => String(taskId)}
                contentInsetAdjustmentBehavior="automatic"
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingBottom: insets.bottom + spacing.md }}
                ListHeaderComponent={
                    <View style={{ padding: spacing.md, gap: spacing.xs }}>
                        <EmojiText variant="body" text={`${line.displayId} ${line.title}`} />
                        {line.fix.owner ? (
                            <ThemedText variant="footnote">
                                {format(w.theirs, {
                                    task: line.displayId,
                                    name: line.fix.owner,
                                })}
                            </ThemedText>
                        ) : null}
                    </View>
                }
                renderItem={({ item, index }) => {
                    const facts = [item.displayId, item.milestone ? w.placesMilestone : ""]
                        .filter(Boolean)
                        .join(" · ");
                    const title = item.taskId ? item.title : w.placesNone;
                    return (
                        <CardRow
                            {...placeOf(index, rows.length)}
                            onSheet
                            label={[title, facts].filter(Boolean).join(". ")}
                            onPress={() => pick(item)}
                            style={{ minHeight: 52, paddingVertical: spacing.sm }}
                        >
                            <View style={{ flex: 1, justifyContent: "center", gap: 2 }}>
                                <EmojiText variant="body" text={title} />
                                {facts ? (
                                    <ThemedText variant="footnote">{facts}</ThemedText>
                                ) : null}
                            </View>
                        </CardRow>
                    );
                }}
                ListFooterComponent={
                    !read || read.query !== query ? (
                        <ActivityIndicator
                            color={colors.textSecondary}
                            style={{ padding: spacing.md }}
                        />
                    ) : note ? (
                        <ThemedText
                            variant="secondary"
                            accessibilityRole={read.failed ? "alert" : undefined}
                            style={{ textAlign: "center", padding: spacing.lg }}
                        >
                            {note}
                        </ThemedText>
                    ) : undefined
                }
            />
        </>
    );
}
