/** Where a note goes: My Notes, its folders and the team's, with the one it is in now ticked. */
import { router, Stack, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, View } from "react-native";

import { MessageView } from "@/components/message-view";
import { CardRow, placeOf } from "@/components/rows";
import { SheetClose } from "@/components/sheet-close";
import { ThemedText } from "@/components/themed-text";
import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { colors, MIN_TOUCH, spacing, useIconScale } from "@/theme";
import { format } from "@shared/format";
import { type MovePlace, noteProblem, placesForNote } from "@shared/note-actions";

import { useNotes } from "./use-notes";

const STEP = 20;
const ICON = 22;

export function MoveNoteScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const words = t.notes.file;
    const { id } = useLocalSearchParams<{ id?: string }>();
    const { value, status } = useNotes().page;
    const state = useDataState();
    const does = state.status === "ready" ? state.data.noteActions : null;
    const [moving, setMoving] = useState<number | null | undefined>(undefined);
    const scale = useIconScale();
    const open = useRef(true);
    useEffect(() => {
        open.current = true;
        return () => {
            open.current = false;
        };
    }, []);
    const note = value?.notes.find((one) => one.kind === "personal" && one.id === id);
    const places = value && note ? placesForNote(value, note.folder, note.parent !== null) : [];
    useEffect(() => {
        if (status === "ready") onReady?.();
    }, [status, onReady]);

    async function move(place: MovePlace) {
        if (!note || !does || moving !== undefined) return;
        haptics.selection();
        setMoving(place.id);
        try {
            await does.move(note.id, place.id);
            haptics.success();
            // Not the screen under it, when the sheet was closed while the move was on its way.
            if (open.current) router.back();
        } catch (error) {
            haptics.error();
            setMoving(undefined);
            Alert.alert(words.problem[noteProblem(error)]);
        }
    }

    function choose(place: MovePlace) {
        if (place.here) return router.back();
        // Into a folder of the team others can read it: the person says so first.
        if (place.section !== "team") return void move(place);
        Alert.alert(format(words.toTeamTitle, { name: place.name }), words.toTeamBody, [
            { text: t.notes.folder.cancel, style: "cancel" },
            { text: words.moveThere, onPress: () => void move(place) },
        ]);
    }

    return (
        <>
            <Stack.Screen options={{ title: t.notes.folder.moveTitle }} />
            <SheetClose />
            {note ? (
                <ScrollView
                    contentInsetAdjustmentBehavior="automatic"
                    contentContainerStyle={{ padding: spacing.md }}
                >
                    {(["mine", "team"] as const).map((section) => {
                        const some = places.filter((place) => place.section === section);
                        if (!some.length) return null;
                        return (
                            <View key={section} style={{ marginBottom: spacing.md }}>
                                {section === "team" ? (
                                    <ThemedText
                                        accessibilityRole="header"
                                        style={{
                                            color: colors.textSecondary,
                                            marginBottom: spacing.sm,
                                        }}
                                    >
                                        {t.notes.sections.team}
                                    </ThemedText>
                                ) : null}
                                {some.map((place, index) => (
                                    <CardRow
                                        key={place.id ?? "top"}
                                        {...placeOf(index, some.length)}
                                        onSheet
                                        indent={place.depth * STEP + ICON * scale + spacing.md}
                                        selected={place.here}
                                        label={place.name || t.notes.sections.mine}
                                        onPress={() => choose(place)}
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
                                                    {t.notes.sections.mine}
                                                </ThemedText>
                                            ) : (
                                                <ThemedText style={{ flex: 1 }}>
                                                    {place.name}
                                                </ThemedText>
                                            )}
                                            {moving === place.id ? (
                                                <ActivityIndicator
                                                    accessibilityLabel={t.loading}
                                                />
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
                            </View>
                        );
                    })}
                </ScrollView>
            ) : status === "ready" ? (
                <MessageView title={t.notes.file.gone} body={t.notFound.body} />
            ) : null}
        </>
    );
}
