import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { UndoButton } from "@/features/capture/undo-button";
import { colors, radius, spacing } from "@/theme";

import { hideToast, useToast } from "./toast";
import { useSafety } from "./use-safety";

/** Over the whole app, above the message field and the tab bar. */
const ABOVE_BOTTOM = 72;

export function SafetyToast() {
    const toast = useToast();
    const insets = useSafeAreaInsets();
    const signedIn = useSafety() !== null;
    // It names a person: it does not outlast a sign-out.
    useEffect(() => {
        if (!signedIn) hideToast();
    }, [signedIn]);
    if (!toast || !signedIn) return null;
    const { action } = toast;
    return (
        <View
            pointerEvents="box-none"
            style={{
                position: "absolute",
                start: spacing.md,
                end: spacing.md,
                bottom: insets.bottom + ABOVE_BOTTOM,
            }}
        >
            <View
                style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "flex-end",
                    paddingStart: spacing.md,
                    paddingEnd: spacing.xs,
                    paddingVertical: spacing.xs,
                    borderRadius: radius.rows,
                    borderCurve: "continuous",
                    backgroundColor: colors.raised,
                    boxShadow: "0 4px 16px rgba(0, 0, 0, 0.18)",
                }}
            >
                <View
                    accessibilityLiveRegion="polite"
                    style={{
                        flexGrow: 1,
                        flexShrink: 1,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: spacing.sm,
                        paddingVertical: spacing.sm,
                        paddingEnd: spacing.sm,
                    }}
                >
                    <SymbolView
                        name={
                            toast.tone === "done"
                                ? "checkmark.circle.fill"
                                : "exclamationmark.circle.fill"
                        }
                        tintColor={toast.tone === "done" ? colors.ok : colors.danger}
                        size={20}
                    />
                    <ThemedText variant="callout" style={{ flexShrink: 1 }}>
                        {toast.text}
                    </ThemedText>
                </View>
                {action ? <UndoButton title={action.title} onPress={action.run} /> : null}
            </View>
        </View>
    );
}
