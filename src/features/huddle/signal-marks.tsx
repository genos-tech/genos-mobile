/** A raised hand and a reaction in the corner of a face. The tile itself says the hand aloud. */
import { Text, View } from "react-native";
import Animated, { FadeInDown, ReduceMotion } from "react-native-reanimated";

import { colors, motion, radius, spacing } from "@/theme";
import type { CallPerson } from "@shared/huddle-call";

const COMES = FadeInDown.duration(motion.change).reduceMotion(ReduceMotion.System);

/** A picture and not a text: it has its place in a line, whatever the text size. */
export const Emoji = ({ value, size }: { value: string; size: number }) => (
    <Text allowFontScaling={false} style={{ fontSize: size, color: colors.text }}>
        {value}
    </Text>
);

export function SignalMarks({
    person: { handUp, reaction },
}: {
    person: Pick<CallPerson, "handUp" | "reaction">;
}) {
    if (!handUp && !reaction) return null;
    return (
        <View
            pointerEvents="none"
            style={{
                position: "absolute",
                top: spacing.sm,
                end: spacing.sm,
                flexDirection: "row",
                gap: spacing.xs,
            }}
        >
            {handUp ? <Mark emoji="✋" /> : null}
            {/* Another one comes in anew. */}
            {reaction ? <Mark key={reaction} emoji={reaction} /> : null}
        </View>
    );
}

const Mark = ({ emoji }: { emoji: string }) => (
    <Animated.View
        entering={COMES}
        testID={`mark-${emoji}`}
        style={{
            width: 40,
            height: 40,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: radius.full,
            backgroundColor: colors.onGlass,
        }}
    >
        <Emoji value={emoji} size={24} />
    </Animated.View>
);
