/** The sign of `working`, over whatever is up: a sheet, a modal, a call. */
import { type ReactNode, useEffect, useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut, ReduceMotion } from "react-native-reanimated";
import { FullWindowOverlay } from "react-native-screens";

import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { announce } from "@/platform/screen-reader";
import { useTestPress } from "@/platform/test-press";
import { colors, radius, spacing } from "@/theme";

import { type Job, useWorking, working } from "./working";

/** What is quicker than this shows nothing, so that nothing only flickers by. */
export const SHOWS_AFTER_MS = 150;
/** After this the screen takes taps again: a server that hangs must not hold the person. */
export const HOLDS_FOR_MS = 12_000;
const SCREEN_IN_MS = 4000;

const COMES = FadeIn.duration(150).reduceMotion(ReduceMotion.System);
const GOES = FadeOut.duration(150).reduceMotion(ReduceMotion.System);

/** `holds`: VoiceOver too stays off what is under it. */
const Over = ({ holds, children }: { holds: boolean; children: ReactNode }) =>
    Platform.OS === "ios" ? (
        <FullWindowOverlay unstable_accessibilityContainerViewIsModal={holds}>
            {children}
        </FullWindowOverlay>
    ) : (
        children
    );

export function WorkingHost() {
    const job = useWorking();
    // For the pictures: the test data answers at once, so the sign is held up for them. Only once
    // the screen of the picture is in, or a sheet would come up over it.
    useTestPress(
        "working-sign",
        () =>
            new Promise<void>((pressed) =>
                setTimeout(() => {
                    void working("deleting", () => new Promise(() => {}));
                    pressed();
                }, SCREEN_IN_MS)
            )
    );
    return job ? <Sign key={job.id} job={job} /> : null;
}

function Sign({ job }: { job: Job }) {
    const words = useMessages().working[job.doing];
    const [stage, setStage] = useState<"wait" | "shown" | "long">("wait");
    useEffect(() => {
        const show = setTimeout(() => setStage("shown"), SHOWS_AFTER_MS);
        const free = setTimeout(() => setStage("long"), HOLDS_FOR_MS);
        return () => {
            clearTimeout(show);
            clearTimeout(free);
        };
    }, []);
    const shown = stage !== "wait";
    useEffect(() => {
        if (shown) announce(words);
    }, [shown, words]);
    return (
        <Over holds={stage !== "long"}>
            <View
                testID="working"
                pointerEvents={stage === "long" ? "none" : "auto"}
                style={[
                    StyleSheet.absoluteFill,
                    { alignItems: "center", justifyContent: "center" },
                ]}
            >
                {shown ? (
                    <Animated.View
                        entering={COMES}
                        exiting={GOES}
                        accessible
                        accessibilityRole="progressbar"
                        accessibilityLabel={words}
                        style={{
                            alignItems: "center",
                            gap: spacing.sm,
                            minWidth: 128,
                            maxWidth: "80%",
                            padding: spacing.lg,
                            borderRadius: radius.rows,
                            borderCurve: "continuous",
                            backgroundColor: colors.raised,
                            boxShadow: "0 8px 32px rgba(0, 0, 0, 0.28)",
                        }}
                    >
                        <ActivityIndicator size="large" color={colors.textSecondary} />
                        <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                            {words}
                        </ThemedText>
                    </Animated.View>
                ) : null}
            </View>
        </Over>
    );
}
