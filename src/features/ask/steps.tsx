import { SymbolView } from "expo-symbols";
import { View } from "react-native";

import { BreathingMark } from "@/components/loading/breathing-mark";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, spacing, useIconScale } from "@/theme";
import type { AskStep } from "@shared/ask";
import { type StepLine, stepLines } from "@shared/ask-steps";
import { format } from "@shared/format";

const SIZE = 24;

const DONE = { name: "checkmark.circle", color: colors.ok } as const;
const FAILED = { name: "minus.circle", color: colors.textSecondary } as const;

/**
 * What Genos does before it writes. The Genos mark breathes at what runs now. Once there is text,
 * only that one line is left, under it: what is above a text that is being read must not move.
 */
export function Steps({
    steps,
    writing,
    thinking,
}: {
    steps: AskStep[];
    writing: boolean;
    /** No more text has come for a while. */
    thinking: boolean;
}) {
    const t = useMessages().ask;
    const lines = stepLines(steps);
    const running = lines.some((line) => line.state === "running");
    const shown: (StepLine | null)[] = writing
        ? lines.filter((line) => line.state === "running")
        : [...lines];
    // Null: nothing special, it thinks.
    if (!running && (!writing || thinking)) shown.push(null);
    if (!shown.length) return null;
    return (
        <View style={{ gap: spacing.sm }}>
            {shown.map((line) => {
                const name = t.steps[line?.kind ?? "thinking"];
                const state = line?.state ?? "running";
                const spoken = {
                    running: t.stepRunning,
                    done: t.stepDone,
                    failed: t.stepFailed,
                }[state];
                return (
                    <View
                        key={line?.kind ?? "thinking"}
                        accessible
                        accessibilityRole="text"
                        accessibilityLabel={format(spoken, { step: name })}
                        style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
                    >
                        <Mark state={state} />
                        <ThemedText
                            variant="secondary"
                            style={[
                                { flex: 1 },
                                state === "running" && { color: colors.text, fontWeight: "500" },
                            ]}
                        >
                            {name}
                        </ThemedText>
                    </View>
                );
            })}
        </View>
    );
}

function Mark({ state }: { state: StepLine["state"] }) {
    const scale = useIconScale();
    const size = SIZE * scale;
    if (state === "running") return <BreathingMark size={size} />;
    const { name, color } = state === "done" ? DONE : FAILED;
    return (
        <View style={{ width: size, alignItems: "center" }}>
            <SymbolView name={name} tintColor={color} size={20 * scale} />
        </View>
    );
}
