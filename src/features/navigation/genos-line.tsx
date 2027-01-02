/**
 * The line above the tab bar on every tab: write something down on the left, ask Genos on the
 * right. Two buttons, because asking uses AI credits and writing down does not. The system gives
 * it its glass. It stays in its place while scrolling, as the tab bar does.
 *
 * In Chats a wide line would look like the box a message is written in, so writing down is a small
 * button there.
 */
import { router, usePathname } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef } from "react";
import { Image, View } from "react-native";

import { Press } from "@/components/press";
import { useUndo } from "@/components/undo";
import { ThemedText } from "@/components/themed-text";
import { UndoButton } from "@/features/capture/undo-button";
import { useCapture, useCaptureActions, useNoticeText } from "@/features/capture/use-capture";
import { useMessages } from "@/i18n";
import { announce } from "@/platform/screen-reader";
import { markCheck } from "@/platform/simulator-check";
import { useSize } from "@/platform/size";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";
import { format } from "@shared/format";

import genosMark from "../../../assets/genos-mark.png";

export function GenosLine({ small }: { small?: boolean }) {
    const t = useMessages();
    const placement = NativeTabs.BottomAccessory.usePlacement();
    const capture = useCaptureActions();
    const state = useCapture();
    const noticeText = useNoticeText();
    const row = useUndo();
    // The newest one: a row that is acted on takes the place of what was saved before.
    const notice = row ? null : state?.notice;
    const toCheck = state?.items.filter((item) => item.stopped).length ?? 0;
    const path = usePathname();
    const shownPath = useRef(path);
    useEffect(() => {
        shownPath.current = path;
    }, [path]);
    const undo = async () => {
        // The text is in the sheet again, so that is what the person sees. Not when they went
        // somewhere else meanwhile.
        if (await capture?.undo()) {
            if (shownPath.current === path) router.navigate("/capture");
        } else announce(t.capture.notUndone);
    };
    const size = useSize(() => markCheck("genosLine", placement));
    /** Nothing to say: only the way to write something down. */
    const button = small && !row && !notice && !toCheck;
    return (
        <View
            {...size}
            style={{
                flex: 1,
                flexDirection: "row",
                alignItems: "center",
                borderRadius: radius.full,
                backgroundColor: colors.onGlass,
            }}
        >
            {button ? (
                <View style={{ flex: 1, alignItems: "flex-start", paddingStart: spacing.xs }}>
                    <Press
                        accessibilityRole="button"
                        onPress={() => router.push("/capture")}
                        style={{ minHeight: MIN_TOUCH, justifyContent: "center" }}
                    >
                        <View
                            style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: spacing.xs,
                                paddingHorizontal: spacing.md,
                                minHeight: 34,
                                borderRadius: radius.full,
                                backgroundColor: colors.accentSubtle,
                            }}
                        >
                            <SymbolView
                                name="pencil.line"
                                tintColor={colors.accentText}
                                size={16}
                            />
                            <ThemedText
                                variant="callout"
                                numberOfLines={1}
                                maxFontSizeMultiplier={1.3}
                                style={{ color: colors.accentText, fontWeight: "600" }}
                            >
                                {t.capture.small}
                            </ThemedText>
                        </View>
                    </Press>
                </View>
            ) : (
                <Press
                    // Named by what it shows, so Voice Control can press it by saying that.
                    accessibilityRole="button"
                    onPress={() => router.push("/capture")}
                    style={{
                        flex: 1,
                        minHeight: MIN_TOUCH,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: spacing.sm,
                        paddingStart: spacing.md,
                    }}
                >
                    <SymbolView
                        name={
                            row
                                ? "checkmark.circle.fill"
                                : notice
                                  ? notice.kind === "saved"
                                      ? "checkmark.circle.fill"
                                      : "clock"
                                  : toCheck
                                    ? "exclamationmark.circle.fill"
                                    : "pencil.line"
                        }
                        tintColor={
                            row || notice?.kind === "saved"
                                ? colors.ok
                                : !notice && toCheck
                                  ? colors.danger
                                  : colors.textSecondary
                        }
                        size={18}
                    />
                    <ThemedText
                        variant="callout"
                        numberOfLines={1}
                        // The system fixes the line's height, so the text cannot grow without end.
                        maxFontSizeMultiplier={1.3}
                        style={{
                            flexShrink: 1,
                            color: row || notice || toCheck ? colors.text : colors.textSecondary,
                        }}
                    >
                        {row
                            ? row.text
                            : notice
                              ? noticeText(notice)
                              : toCheck
                                ? format(t.capture.check, { count: toCheck })
                                : t.capture.line}
                    </ThemedText>
                </Press>
            )}
            {row ? (
                row.undo && <UndoButton title={t.capture.undo} onPress={row.undo} />
            ) : notice?.canUndo ? (
                <UndoButton title={t.capture.undo} onPress={() => void undo()} />
            ) : null}
            <Press
                accessibilityRole="button"
                accessibilityLabel={t.ask.open}
                onPress={() => router.push("/ask")}
                style={{
                    width: MIN_TOUCH + spacing.sm,
                    minHeight: MIN_TOUCH,
                    alignItems: "center",
                    justifyContent: "center",
                }}
            >
                {/* The mark has its own colors and is never tinted. */}
                <Image source={genosMark} style={{ width: 24, height: 23 }} />
            </Press>
        </View>
    );
}
