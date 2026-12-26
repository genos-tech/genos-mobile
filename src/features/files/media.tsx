import type { SymbolViewProps } from "expo-symbols";
import { useState } from "react";
import { ActivityIndicator, Image, Pressable, View } from "react-native";

import { LineSymbol } from "@/components/line-symbol";
import { MEDIA_ICON } from "@/components/media-icon";
import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { useReducedMotion } from "@/platform/reduced-motion";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";
import type { Block } from "@shared/body";
import { shownName, sizeIn } from "@shared/file-kind";
import type { FileState } from "@shared/files";
import { format } from "@shared/format";

import { canOpen, problemText, useFile, useFiles, useOpenFile, useOutgoing } from "./use-files";

type MediaBlock = Extract<Block, { kind: "media" }>;

const WIDEST = 236;
const HIGHEST = 280;
/** Narrower than this, a picture has no room for words. */
const NARROW = 150;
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
export function Media({
    block,
    onLongPress,
    onGrouped,
}: {
    block: MediaBlock;
    onLongPress?: () => void;
    /** On the darker ground of a screen with cards, where a file is a card like the others. */
    onGrouped?: boolean;
}) {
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
    // A still picture is drawn from a smaller copy. Opening it fetches the whole one.
    const small = media === "image";
    const loaded = useFile(url, name, drawn && !waiting, small);
    const whole = useFile(url, name, false);
    // Until there is something to draw, the whole one says how it is coming. What it could not do
    // before does not stand in for a copy that is on its way.
    const ownWord =
        loaded.status === "ready" ||
        whole.status === "none" ||
        (loaded.status === "loading" && whole.status === "failed");
    const coming = ownWord ? loaded : whole;
    const state: FileState = waiting ? { status: "ready", file: waiting } : coming;
    // The address of one that the system could not draw after all.
    const [broken, setBroken] = useState<string | null>(null);

    const onPress = canOpen(url, files, outgoing) ? () => void open(url, name) : undefined;
    const loading = state.status === "none" || state.status === "loading";
    if (drawn && broken !== url && (loading || (state.status === "ready" && state.file.picture))) {
        const file = state.status === "ready" ? state.file : null;
        const size = sizeIn(url) ?? file?.size;
        return (
            <Press
                dim={0.8}
                onPress={onPress}
                onLongPress={onLongPress}
                style={{
                    ...(size ? frameOf(size) : USUAL),
                    maxWidth: "100%",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                    borderRadius: radius.card,
                    borderCurve: "continuous",
                    backgroundColor: colors.fill,
                }}
            >
                {file ? (
                    <Image
                        source={{ uri: file.uri }}
                        // Read at the size of this frame, not at its own.
                        resizeMode="cover"
                        onError={() => {
                            if (!files?.lost(url, small)) setBroken(url);
                        }}
                        style={{ width: "100%", height: "100%" }}
                    />
                ) : (
                    <ActivityIndicator color={colors.textSecondary} />
                )}
                {file && !waiting ? (
                    <Opening state={whole} narrow={!!size && frameOf(size).width < NARROW} />
                ) : null}
            </Press>
        );
    }
    return <FileCard {...{ block, state, onPress, onLongPress, onGrouped }} />;
}

/**
 * Over the smaller copy, while the whole picture is on its way to be opened, or why it is not.
 */
function Opening({ state, narrow }: { state: FileState; narrow: boolean }) {
    const t = useMessages();
    if (state.status === "loading") {
        return (
            <View style={[OVER, { alignSelf: "center", top: "50%", marginTop: -MIN_TOUCH / 2 }]}>
                <ActivityIndicator color={colors.textSecondary} />
            </View>
        );
    }
    if (state.status !== "failed") return null;
    const problem = problemText(state.problem, t);
    if (narrow) {
        return (
            <View
                accessible
                accessibilityLabel={problem}
                style={[OVER, { alignSelf: "center", bottom: 0, paddingHorizontal: 0 }]}
            >
                <LineSymbol name="exclamationmark.circle" tintColor={colors.text} size={22} />
            </View>
        );
    }
    return (
        <View style={[OVER, { bottom: spacing.sm, start: spacing.sm, end: spacing.sm }]}>
            <ThemedText variant="footnote" style={{ textAlign: "center", color: colors.text }}>
                {problem}
            </ThemedText>
        </View>
    );
}

const OVER = {
    position: "absolute",
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.card,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
} as const;

function FileCard({
    block,
    state,
    onPress,
    onLongPress,
    onGrouped,
}: {
    block: MediaBlock;
    state: FileState;
    onPress?: () => void;
    onLongPress?: () => void;
    onGrouped?: boolean;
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
                backgroundColor: onGrouped
                    ? pressed
                        ? colors.fill
                        : colors.surface
                    : pressed
                      ? colors.fill2
                      : colors.fill,
            })}
        >
            <View style={{ width: 22, alignItems: "center" }}>
                {loading ? (
                    <ActivityIndicator color={colors.textSecondary} />
                ) : (
                    <LineSymbol name={icon} tintColor={colors.textSecondary} size={22} />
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
