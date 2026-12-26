/** "Report" under an answer of Genos, next to "Copy". It goes to Genos support. */
import { SymbolView } from "expo-symbols";
import { Pressable } from "react-native";

import { useMessages } from "@/i18n";
import { colors, MIN_TOUCH, spacing } from "@/theme";

import { openReport } from "./actions";
import { useSafetyOn } from "./use-safety";

export function ReportAnswer({ runId, answer }: { runId: string | undefined; answer: string }) {
    const t = useMessages().safety.report;
    // Without the server's name for it there is nothing to report.
    if (!useSafetyOn() || !runId) return null;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.answer}
            onPress={() =>
                openReport({
                    item: { kind: "assistant_answer", runId },
                    title: "answer",
                    quote: { name: "Genos", time: "", text: answer },
                })
            }
            style={({ pressed }) => ({
                minHeight: MIN_TOUCH,
                minWidth: MIN_TOUCH,
                alignItems: "center",
                justifyContent: "center",
                marginVertical: -spacing.sm,
                opacity: pressed ? 0.5 : 1,
            })}
        >
            <SymbolView name="exclamationmark.bubble" tintColor={colors.textSecondary} size={19} />
        </Pressable>
    );
}
