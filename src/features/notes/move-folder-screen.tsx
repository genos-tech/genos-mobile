/** Where a folder goes: the folders it can stand in, with the one it is in now ticked. */
import { router, Stack, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, View } from "react-native";

import { MessageView } from "@/components/message-view";
import { CardRow, placeOf } from "@/components/rows";
import { SheetClose } from "@/components/sheet-close";
import { ThemedText } from "@/components/themed-text";
import { EmojiText } from "@/features/emoji/emoji-text";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { colors, MIN_TOUCH, spacing, useIconScale } from "@/theme";
import { type Destination, destinationsOf, problemOf } from "@shared/note-folders";

import { useFolderActions } from "./use-folder-actions";
import { useNotes } from "./use-notes";

const STEP = 20;
const ICON = 22;

export function MoveFolderScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const { id } = useLocalSearchParams<{ id?: string }>();
    const { value, status } = useNotes().page;
    const { does } = useFolderActions();
    const [moving, setMoving] = useState<number | null | undefined>(undefined);
    const scale = useIconScale();
    const open = useRef(true);
    useEffect(() => {
        open.current = true;
        return () => {
            open.current = false;
        };
    }, []);
    const folder = value?.folders.find((one) => String(one.id) === id);
    const places = value && folder ? destinationsOf(value, folder) : [];
    useEffect(() => {
        if (status === "ready") onReady?.();
    }, [status, onReady]);

    async function choose(place: Destination) {
        if (!folder || !does || moving !== undefined) return;
        if (place.here) return router.back();
        haptics.selection();
        setMoving(place.id);
        try {
            await does.move(folder, place.id);
            haptics.success();
            // Not the screen under it, when the sheet was closed while the move was on its way.
            if (open.current) router.back();
        } catch (error) {
            haptics.error();
            setMoving(undefined);
            Alert.alert(t.notes.folder.problem[problemOf(error)]);
        }
    }

    return (
        <>
            <Stack.Screen options={{ title: t.notes.folder.moveTitle }} />
            <SheetClose />
            {folder ? (
                <ScrollView
                    contentInsetAdjustmentBehavior="automatic"
                    contentContainerStyle={{ padding: spacing.md }}
                >
                    {places.map((place, index) => (
                        <CardRow
                            key={place.id ?? "top"}
                            {...placeOf(index, places.length)}
                            onSheet
                            indent={place.depth * STEP + ICON * scale + spacing.md}
                            selected={place.here}
                            label={place.name || t.notes.sections[folder.section]}
                            onPress={() => void choose(place)}
                        >
                            <View
                                style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: spacing.md,
                                    minHeight: MIN_TOUCH,
                                    paddingVertical: 10,
                                    paddingStart: place.depth * STEP,
                                }}
                            >
                                <SymbolView
                                    name={place.id === null ? "tray.full" : "folder"}
                                    tintColor={colors.accentText}
                                    size={ICON * scale}
                                />
                                {place.id === null ? (
                                    <ThemedText style={{ flex: 1 }}>
                                        {t.notes.sections[folder.section]}
                                    </ThemedText>
                                ) : (
                                    <EmojiText style={{ flex: 1 }} text={place.name} />
                                )}
                                {moving === place.id ? (
                                    <ActivityIndicator accessibilityLabel={t.loading} />
                                ) : place.here ? (
                                    <SymbolView
                                        name="checkmark"
                                        tintColor={colors.accentText}
                                        size={16 * scale}
                                    />
                                ) : null}
                            </View>
                        </CardRow>
                    ))}
                </ScrollView>
            ) : status === "ready" ? (
                <MessageView title={t.notes.folderGone.title} body={t.notes.folderGone.body} />
            ) : null}
        </>
    );
}
