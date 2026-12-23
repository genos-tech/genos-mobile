import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useState } from "react";
import { ActivityIndicator, Image, Pressable, View } from "react-native";

import { MEDIA_ICON } from "@/components/media-icon";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { useReducedMotion } from "@/platform/reduced-motion";
import { colors, MIN_TOUCH, radius } from "@/theme";
import type { Block } from "@shared/body";
import { shownName, sizeIn } from "@shared/file-kind";
import type { FileState } from "@shared/files";
import { format } from "@shared/format";

import { canOpen, problemText, useFile, useFiles, useOpenFile, useOutgoing } from "./use-files";

type MediaBlock = Extract<Block, { kind: "media" }>;

const WIDEST = 236;
const HIGHEST = 280;
/** Before anything is known about a picture. */
const USUAL = { width: 236, height: 177 };

/** As large as it is, up to the frame, and never too small to tap. */
export function frameOf(size: { width: number; height: number }) {
    const scale = Math.min(WIDEST / size.width, HIGHEST / size.height, 1);
    return {
        width: Math.max(MIN_TOUCH, Math.round(size.width * scale)),
        height: Math.max(MIN_TOUCH, Math.round(size.height * scale)),
    };
}

/** A picture, or a card with the name for any other file. */
export function Media({ block, onLongPress }: { block: MediaBlock; onLongPress?: () => void }) {
    const { url, name, media } = block;
    const still = useReducedMotion();
    const files = useFiles();
    const outgoing = useOutgoing();
    // Of a message that is not sent yet: it is on this device.
    const waiting = outgoing?.here(url);
    const open = useOpenFile();
    // A moving one would start by itself.
    const drawn =
        (!!waiting || !!files?.source(url)) && (media === "image" || (media === "gif" && !still));
    const loaded = useFile(url, name, drawn && !waiting);
    const state: FileState = waiting ? { status: "ready", file: waiting } : loaded;
    // The address of one that the system could not draw after all.
    const [broken, setBroken] = useState<string | null>(null);

    const onPress = canOpen(url, files, outgoing) ? () => void open(url, name) : undefined;
    const loading = state.status === "none" || state.status === "loading";
    if (drawn && broken !== url && (loading || (state.status === "ready" && state.file.picture))) {
        const file = state.status === "ready" ? state.file : null;
        const size = sizeIn(url) ?? file?.size;
        return (
            <Pressable
                onPress={onPress}
                onLongPress={onLongPress}
                style={({ pressed }) => ({
                    ...(size ? frameOf(size) : USUAL),
                    maxWidth: "100%",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                    borderRadius: radius.card,
                    borderCurve: "continuous",
                    backgroundColor: colors.fill,
                    opacity: pressed ? 0.8 : 1,
                })}
            >
                {file ? (
                    <Image
                        source={{ uri: file.uri }}
                        // Read at the size of this frame, not at its own.
                        resizeMode="cover"
                        onError={() => {
                            if (!files?.lost(url)) setBroken(url);
                        }}
                        style={{ width: "100%", height: "100%" }}
                    />
                ) : (
                    <ActivityIndicator color={colors.textSecondary} />
                )}
            </Pressable>
        );
    }
    return <FileCard {...{ block, state, onPress, onLongPress }} />;
}

function FileCard({
    block,
    state,
    onPress,
    onLongPress,
}: {
    block: MediaBlock;
    state: FileState;
    onPress?: () => void;
    onLongPress?: () => void;
}) {
    const t = useMessages();
    const kind = t.chats.row.media[block.media];
    const name = shownName(block.name);
    const failed = state.status === "failed";
    const loading = state.status === "loading";
    const detail = failed
        ? problemText(state.problem, t)
        : loading
          ? state.done === null
              ? t.loading
              : format(t.file.loading, { percent: Math.round(state.done * 100) })
          : name
            ? kind
            : null;
    const icon: SymbolViewProps["name"] = !failed
        ? MEDIA_ICON[block.media]
        : state.problem === "too-large"
          ? "arrow.down.circle"
          : "exclamationmark.circle";
    return (
        <Pressable
            disabled={!onPress}
            onPress={onPress}
            onLongPress={onLongPress}
            style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                minHeight: MIN_TOUCH,
                paddingVertical: 10,
                paddingHorizontal: 12,
                borderRadius: radius.card,
                borderCurve: "continuous",
                backgroundColor: pressed ? colors.fill2 : colors.fill,
            })}
        >
            <View style={{ width: 22, alignItems: "center" }}>
                {loading ? (
                    <ActivityIndicator color={colors.textSecondary} />
                ) : (
                    <SymbolView name={icon} tintColor={colors.textSecondary} size={22} />
                )}
            </View>
            <View style={{ flex: 1 }}>
                <ThemedText
                    variant="secondary"
                    numberOfLines={2}
                    style={{ color: colors.text, fontWeight: "500" }}
                >
                    {name || kind}
                </ThemedText>
                {detail ? (
                    <ThemedText variant="footnote" style={{ fontVariant: ["tabular-nums"] }}>
                        {detail}
                    </ThemedText>
                ) : null}
            </View>
        </Pressable>
    );
}
