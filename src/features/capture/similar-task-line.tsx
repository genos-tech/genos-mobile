import { useRouter } from "expo-router";
import { View } from "react-native";

import { LineSymbol } from "@/components/line-symbol";
import { Comes } from "@/components/moves";
import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { EmojiText, useSpokenEmoji } from "@/features/emoji/emoji-text";
import { openPeek } from "@/features/peek/peek";
import { StatusIcon } from "@/features/tasks/status";
import { useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { colors, MIN_TOUCH, useIconScale } from "@/theme";
import type { SimilarTask } from "@shared/title-hint";

/** Names a task that is very likely the same. The whole line shows it, over what is being written. */
export function SimilarTaskLine({ task }: { task: SimilarTask }) {
    const t = useMessages();
    const router = useRouter();
    const scale = useIconScale();
    const spokenOf = useSpokenEmoji();
    const open = () =>
        openPeek(router, {
            peek: { kind: "task", id: task.id },
            open: () => {
                // The text is kept, and is there again when the sheet is opened.
                router.dismiss();
                router.push(`/task/${task.id}`);
            },
        });
    useTestPress("similar-task", open);
    const label = [
        `${t.capture.looksLike} ${task.title}`,
        task.status,
        task.isMilestone ? t.tasks.milestone : "",
        task.displayId,
    ];
    return (
        <Comes how="fade" on>
            <Press
                accessibilityRole="button"
                accessibilityLabel={spokenOf(label.filter(Boolean).join(". "))}
                onPress={open}
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    minHeight: MIN_TOUCH,
                    paddingHorizontal: 20,
                }}
            >
                <StatusIcon status={task.status} size={16 * scale} />
                <View style={{ flex: 1 }}>
                    <ThemedText variant="caption" style={{ color: colors.textSecondary }}>
                        {t.capture.looksLike}
                    </ThemedText>
                    <EmojiText
                        variant="footnote"
                        numberOfLines={2}
                        style={{ fontWeight: "500", color: colors.text }}
                        text={task.title}
                    />
                </View>
                <LineSymbol name="chevron.forward" tintColor={colors.textTertiary} size={12} />
            </Press>
        </Comes>
    );
}
