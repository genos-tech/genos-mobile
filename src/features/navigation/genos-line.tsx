/**
 * The line above the tab bar on every tab: write something down on the left, ask Genos on the
 * right. Two buttons, because asking uses AI credits and writing down does not. The system gives
 * it its glass and folds it into the tab bar while scrolling.
 */
import { router, usePathname } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef } from "react";
import { Image, Pressable, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useUndo } from "@/components/undo";
import { UndoButton } from "@/features/capture/undo-button";
import { useCapture, useCaptureActions, useNoticeText } from "@/features/capture/use-capture";
import { useMessages } from "@/i18n";
import { announce } from "@/platform/screen-reader";
import { markCheck } from "@/platform/simulator-check";
import { useSize } from "@/platform/size";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import { format } from "@shared/format";

import genosMark from "../../../assets/genos-mark.png";

export function GenosLine() {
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
    return (
        <View {...size} style={{ flex: 1, flexDirection: "row", alignItems: "center" }}>
            <Pressable
                // Named by what it shows, so Voice Control can press it by saying that.
                accessibilityRole="button"
                onPress={() => router.push("/capture")}
                style={({ pressed }) => ({
                    flex: 1,
                    minHeight: MIN_TOUCH,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.sm,
                    paddingStart: spacing.md,
                    opacity: pressed ? 0.6 : 1,
                })}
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
                              : colors.textTertiary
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
                        color: row || notice || toCheck ? colors.text : colors.textTertiary,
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
            </Pressable>
            {row ? (
                <UndoButton title={t.capture.undo} onPress={row.undo} />
            ) : notice?.canUndo ? (
                <UndoButton title={t.capture.undo} onPress={() => void undo()} />
            ) : null}
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.ask.open}
                onPress={() => router.push("/ask")}
                style={({ pressed }) => ({
                    width: MIN_TOUCH + spacing.sm,
                    minHeight: MIN_TOUCH,
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: pressed ? 0.6 : 1,
                })}
            >
                {/* The mark has its own colors and is never tinted. */}
                <Image source={genosMark} style={{ width: 24, height: 23 }} />
            </Pressable>
        </View>
    );
}
