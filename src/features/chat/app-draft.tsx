/**
 * What a connected AI app wrote for this person to send, over the message field. It is read here
 * and put in the field; only the field sends.
 */
import { SymbolView } from "expo-symbols";
import { type ComponentRef, useRef } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, ReduceMotion } from "react-native-reanimated";

import { Button } from "@/components/button";
import { ThemedText } from "@/components/themed-text";
import { ViaAppMark } from "@/components/via-app-mark";
import { UndoButton } from "@/features/capture/undo-button";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors, motion, radius, spacing, useIconScale, useLargeText } from "@/theme";
import { format } from "@shared/format";
import { type ViaApp, VIA_APP_NAMES } from "@shared/via-app";

import type { AppDraftField } from "./use-app-draft";

const COMES = FadeIn.duration(motion.change).reduceMotion(ReduceMotion.Never);

/** An app without a mark of its own still says that no person wrote it. */
function Mark({ app, size }: { app: ViaApp | null; size: number }) {
    const scale = useIconScale();
    if (app) return <ViaAppMark app={app} size={size} spoken />;
    return <SymbolView name="sparkles" tintColor={colors.accentText} size={size * scale} />;
}

const useSource = (app: ViaApp | null): string => {
    const { from, otherApp } = useMessages().chat.appDraft;
    return format(from, { app: app ? VIA_APP_NAMES[app] : otherApp });
};

export function AppDraftCard({
    field,
    hasText,
    typing,
    onUse,
}: {
    field: AppDraftField;
    /** The person has written something: the draft goes under it. */
    hasText: boolean;
    /** With the keyboard open there is room for one line of it. */
    typing: boolean;
    onUse: () => void;
}) {
    const { draft, state, lines, whole } = field;
    const t = useMessages();
    const s = t.chat.appDraft;
    const times = useTimes();
    const now = useToday();
    const large = useLargeText();
    const { height } = useWindowDimensions();
    const text = useRef<ComponentRef<typeof ScrollView>>(null);
    const source = useSource(draft.app);
    const discarded = state === "discarded";
    useTestPress("app-draft-use", discarded ? null : onUse);
    useTestPress("app-draft-discard", discarded ? null : field.discard);

    if (discarded) {
        return (
            <View
                style={[
                    card,
                    {
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        paddingStart: spacing.md,
                    },
                ]}
            >
                <ThemedText variant="secondary" style={{ flexShrink: 1 }}>
                    {s.discarded}
                </ThemedText>
                <UndoButton title={t.capture.undo} onPress={field.undo} />
            </View>
        );
    }
    const time = times.moment(draft.at, now);
    return (
        <Animated.View
            testID="app-draft"
            entering={COMES}
            style={[card, { gap: spacing.sm, paddingVertical: 12 }]}
        >
            <View
                accessible
                accessibilityRole="header"
                accessibilityLabel={`${source}, ${time}`}
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.sm,
                    paddingHorizontal: spacing.md,
                }}
            >
                <Mark app={draft.app} size={18} />
                <View
                    style={{
                        flex: 1,
                        flexDirection: large ? "column" : "row",
                        justifyContent: "space-between",
                        columnGap: spacing.sm,
                    }}
                >
                    <ThemedText
                        variant="footnote"
                        style={{ flexShrink: 1, fontWeight: "600", color: colors.text }}
                    >
                        {source}
                    </ThemedText>
                    <ThemedText variant="footnote" style={{ fontVariant: ["tabular-nums"] }}>
                        {time}
                    </ThemedText>
                </View>
            </View>
            {typing ? (
                <ThemedText
                    variant="secondary"
                    numberOfLines={1}
                    accessibilityLabel={lines}
                    style={[words, { paddingHorizontal: spacing.md }]}
                >
                    {lines.replace(/\s*\n\s*/g, " ")}
                </ThemedText>
            ) : (
                <ScrollView
                    ref={text}
                    style={{ maxHeight: height * (large ? 0.26 : 0.22) }}
                    contentContainerStyle={{ paddingHorizontal: spacing.md }}
                    alwaysBounceVertical={false}
                    keyboardShouldPersistTaps="handled"
                    // Says that there is more of it than can be seen.
                    onContentSizeChange={() => text.current?.flashScrollIndicators()}
                >
                    <ThemedText variant="secondary" style={words}>
                        {lines}
                    </ThemedText>
                </ScrollView>
            )}
            <View
                style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    justifyContent: "flex-end",
                    gap: spacing.sm,
                    paddingHorizontal: 12,
                }}
            >
                <Button small onSheet title={s.discard} onPress={field.discard} />
                <Button
                    small
                    variant="primary"
                    title={
                        whole ? (hasText ? s.addBelow : s.use) : hasText ? s.addText : s.useText
                    }
                    onPress={onUse}
                />
            </View>
        </Animated.View>
    );
}

/** In the field, over the words that came from a draft: also days later it says who wrote them. */
export function AppDraftSource({ app }: { app: ViaApp | null }) {
    const source = useSource(app);
    return (
        <View
            accessible
            accessibilityLabel={source}
            testID="app-draft-source"
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingStart: spacing.md,
                paddingEnd: spacing.md,
                paddingTop: 10,
            }}
        >
            <Mark app={app} size={15} />
            <ThemedText variant="footnote" style={{ flexShrink: 1, fontWeight: "600" }}>
                {source}
            </ThemedText>
        </View>
    );
}

const card = {
    borderRadius: radius.rows,
    borderCurve: "continuous",
    backgroundColor: colors.raised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.separator,
} as const;

const words = { color: colors.text, writingDirection: "auto" } as const;
