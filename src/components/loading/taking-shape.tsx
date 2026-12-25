/**
 * What the app shows while a whole screen is on its way ("Taking shape"): the outline of that
 * screen, the Genos light running across it, and the mark breathing below.
 */
import { useEffect } from "react";
import { View } from "react-native";

import { useMessages } from "@/i18n";
import { announce } from "@/platform/screen-reader";
import { colors, spacing } from "@/theme";
import { LOADING_SHAPES, type LoadingShape } from "@shared/loading-shape";

import { Bone } from "./bone";
import { BreathingMark } from "./breathing-mark";

export function TakingShape({ shape }: { shape: LoadingShape }) {
    const t = useMessages();
    // A sheet has a ground of its own, on which the usual fill cannot be seen in the dark.
    const sheet = shape === "sheet";
    // VoiceOver does not say by itself that something is on its way.
    useEffect(() => announce(t.loading), [t]);
    return (
        <View
            accessible
            accessibilityLabel={t.loading}
            accessibilityState={{ busy: true }}
            testID={`loading-${shape}`}
            style={{ flex: 1, backgroundColor: sheet ? undefined : colors.background }}
        >
            <View style={{ paddingHorizontal: spacing.md, paddingTop: 18 }}>
                {LOADING_SHAPES[shape].map((line, index) => (
                    <View
                        key={index}
                        style={{ flexDirection: "row", gap: 10, marginBottom: line.after }}
                    >
                        {line.pieces.map((piece, at) =>
                            typeof piece === "object" ? (
                                <View key={at} style={{ width: piece.space, flexShrink: 1 }} />
                            ) : (
                                <Bone
                                    key={at}
                                    width={piece}
                                    height={line.height}
                                    radius={line.radius}
                                    color={sheet ? colors.sheetFill : colors.fill}
                                />
                            )
                        )}
                    </View>
                ))}
            </View>
            {/* From the top and by the height, so it stands at the same place in the web page. */}
            <BreathingMark style={{ position: "absolute", left: 0, right: 0, top: "74%" }} />
        </View>
    );
}
