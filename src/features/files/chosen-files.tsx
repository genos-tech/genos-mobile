import { SymbolView } from "expo-symbols";
import { ActivityIndicator, Image, ScrollView, View } from "react-native";

import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { GifPreview } from "@/features/gif/preview";
import { useMessages } from "@/i18n";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";
import { shownName } from "@shared/file-kind";
import { format } from "@shared/format";
import type { Attachment } from "@shared/messages";
import type { Outgoing } from "@shared/outgoing";

import type { ChosenFiles } from "./use-chosen";

const TILE = 76;

/** What will go with the message, in the field over its text. */
export function ChosenTray({
    chosen,
    uriOf,
    start = 10,
}: {
    /** The space before the first one, where it stands in no card. */
    start?: number;
    chosen: Pick<ChosenFiles, "files" | "arriving" | "remove">;
    uriOf: Outgoing["uri"];
}) {
    const t = useMessages();
    const { files, arriving, remove } = chosen;
    if (!files.length && !arriving) return null;
    return (
        <ScrollView
            horizontal
            keyboardShouldPersistTaps="always"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: spacing.sm, paddingHorizontal: start, paddingTop: 10 }}
        >
            {files.map((file) => (
                <Tile key={file.id} file={file} uriOf={uriOf} onRemove={() => remove(file.id)} />
            ))}
            {Array.from({ length: arriving }, (_, index) => (
                <View
                    key={`arriving-${index}`}
                    accessible
                    accessibilityLabel={t.loading}
                    style={[tile, { width: TILE, alignItems: "center", justifyContent: "center" }]}
                >
                    <ActivityIndicator color={colors.textSecondary} />
                </View>
            ))}
        </ScrollView>
    );
}

function Tile({
    file,
    uriOf,
    onRemove,
}: {
    file: Attachment;
    uriOf: Outgoing["uri"];
    onRemove: () => void;
}) {
    const t = useMessages();
    const name = shownName(file.name);
    const uri = file.picture && !file.linked ? uriOf(file.id) : null;
    return (
        <View>
            {file.linked ? (
                <View
                    accessible
                    accessibilityLabel={`${t.chats.row.media.gif} ${name}`}
                    style={[tile, { width: TILE, height: TILE, overflow: "hidden" }]}
                >
                    <GifPreview url={file.linked.preview} title={name} />
                </View>
            ) : uri ? (
                <Image
                    accessible
                    accessibilityLabel={`${t.chats.row.media.image} ${name}`}
                    source={{ uri }}
                    style={[tile, { width: TILE, height: TILE }]}
                />
            ) : (
                <View
                    accessible
                    accessibilityLabel={`${t.chats.row.media.file} ${name}`}
                    style={[tile, { width: TILE * 2, padding: 10, paddingEnd: 36, gap: 6 }]}
                >
                    <SymbolView name="doc" tintColor={colors.textSecondary} size={18} />
                    <ThemedText
                        variant="footnote"
                        numberOfLines={2}
                        maxFontSizeMultiplier={1.4}
                        style={{ color: colors.text, fontWeight: "500" }}
                    >
                        {name}
                    </ThemedText>
                </View>
            )}
            <Press
                accessibilityRole="button"
                accessibilityLabel={format(t.file.add.remove, { name })}
                onPress={onRemove}
                style={{
                    position: "absolute",
                    top: 0,
                    end: 0,
                    width: MIN_TOUCH,
                    height: MIN_TOUCH,
                    alignItems: "flex-end",
                    padding: 5,
                }}
            >
                <View
                    style={{
                        width: 22,
                        height: 22,
                        borderRadius: 11,
                        alignItems: "center",
                        justifyContent: "center",
                        // Can be seen on any picture.
                        backgroundColor: colors.raised,
                        borderWidth: 1,
                        borderColor: colors.separator,
                    }}
                >
                    <SymbolView
                        name="xmark"
                        weight="bold"
                        tintColor={colors.textSecondary}
                        size={10}
                    />
                </View>
            </Press>
        </View>
    );
}

const tile = {
    minHeight: TILE,
    borderRadius: radius.card,
    borderCurve: "continuous",
    // Stands out from the field in light and dark.
    backgroundColor: colors.fill2,
} as const;
