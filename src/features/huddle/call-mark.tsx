/** The call that runs, over every other screen: a tap opens it again. */
import { useGlobalSearchParams, usePathname } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, icons, MIN_TOUCH, radius, spacing } from "@/theme";

import { useCall } from "./huddle";
import { goToCall, HUDDLE_SCREENS, isUnder } from "./open-huddle";
import { timeOf, useEverySecond } from "./time";

/** The bar at the top of a screen. The mark stands below it, where a large title leaves room. */
const BAR = 56;

export function CallMark() {
    const call = useCall();
    const path = usePathname();
    const { kind } = useGlobalSearchParams();
    useEffect(() => isUnder(path, kind), [path, kind]);
    return call && !HUDDLE_SCREENS.includes(path) ? <Mark /> : null;
}

function Mark() {
    const t = useMessages().huddle;
    const insets = useSafeAreaInsets();
    const call = useCall();
    const now = useEverySecond();
    if (!call) return null;
    const me = call.people.find((one) => one.isMe);
    const muted = call.phase === "connected" && !me?.micOn;
    const sharing = !!me?.screen;
    const broken = call.phase !== "connected" && call.phase !== "connecting";
    const time = call.joinedAt === null ? "" : timeOf(now - call.joinedAt);
    return (
        <View
            pointerEvents="box-none"
            style={{ position: "absolute", top: insets.top + BAR + spacing.sm, end: spacing.md }}
        >
            <Press
                accessibilityRole="button"
                accessibilityLabel={[t.openCall, call.chatName, sharing && t.share.on]
                    .filter(Boolean)
                    .join(", ")}
                onPress={goToCall}
                style={{
                    minHeight: MIN_TOUCH,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.sm,
                    paddingHorizontal: spacing.md,
                    borderRadius: radius.full,
                    backgroundColor: colors.accent,
                    boxShadow: "0 4px 16px rgba(0, 0, 0, 0.18)",
                }}
            >
                <SymbolView
                    name={
                        broken
                            ? "wifi.slash"
                            : sharing
                              ? icons.shareScreen
                              : muted
                                ? "mic.slash.fill"
                                : icons.huddle
                    }
                    tintColor={colors.onAccent}
                    size={18}
                />
                <ThemedText
                    variant="callout"
                    maxFontSizeMultiplier={1.6}
                    style={{
                        color: colors.onAccent,
                        fontWeight: "600",
                        fontVariant: ["tabular-nums"],
                    }}
                >
                    {/* In words: the symbol alone did not say that a tap leads back. */}
                    {[t.backToCall, time].filter(Boolean).join(" ")}
                </ThemedText>
            </Press>
        </View>
    );
}
