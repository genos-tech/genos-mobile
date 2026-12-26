import { type SymbolViewProps } from "expo-symbols";
import { Image, View } from "react-native";

import { LineSymbol } from "@/components/line-symbol";
import { CardRow, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { colors, spacing, useIconScale } from "@/theme";
import type { AskAbout } from "@shared/ask-refs";
import { format } from "@shared/format";

import genosMark from "../../../assets/genos-mark.png";

const ICON = 22;
const GAP = 12;

type Idea = { text: string; icon: SymbolViewProps["name"] };

/**
 * Before the first question: what this is for, and three questions to start from. About a task
 * or a thread, they are about that.
 */
export function FirstQuestion({
    about,
    typed,
    onIdea,
}: {
    about?: AskAbout | null;
    typed: string;
    onIdea: (question: string) => void;
}) {
    const t = useMessages().ask;
    const { task, thread } = t.about;
    const scale = useIconScale();
    const [title, ideas]: [string, Idea[]] =
        about?.kind === "task"
            ? [
                  format(task.title, { name: about.label }),
                  [
                      { text: task.ideas.where, icon: "checkmark.circle" },
                      { text: task.ideas.blocking, icon: "exclamationmark.circle" },
                      { text: task.ideas.next, icon: "arrow.forward.circle" },
                  ],
              ]
            : about?.kind === "thread"
              ? [
                    thread.title,
                    [
                        { text: thread.ideas.summary, icon: "text.alignleft" },
                        { text: thread.ideas.decided, icon: "checkmark.circle" },
                        { text: thread.ideas.open, icon: "questionmark.circle" },
                    ],
                ]
              : [
                    t.title,
                    [
                        { text: t.ideas.today, icon: "checkmark.circle" },
                        { text: t.ideas.changed, icon: "clock" },
                        { text: t.ideas.waiting, icon: "person.2" },
                    ],
                ];
    // A tap replaces what is in the field, so never the person's own words.
    const own = typed.trim() !== "" && !ideas.some(({ text }) => text === typed);
    return (
        <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.xl, gap: spacing.lg }}>
            <View style={{ alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.md }}>
                <Image
                    source={genosMark}
                    accessible={false}
                    style={{ width: 60, height: 57, marginBottom: spacing.sm }}
                />
                <ThemedText
                    variant="title"
                    accessibilityRole="header"
                    style={{ textAlign: "center" }}
                >
                    {title}
                </ThemedText>
                {about ? null : (
                    <ThemedText variant="secondary" style={{ textAlign: "center" }}>
                        {t.body}
                    </ThemedText>
                )}
            </View>
            {/* The card has the screen's margin of its own. */}
            <View style={{ marginHorizontal: -spacing.md }}>
                {(own ? [] : ideas).map(({ text, icon }, index) => (
                    <CardRow
                        key={text}
                        {...placeOf(index, ideas.length)}
                        onSheet
                        indent={ICON * scale + GAP}
                        label={text}
                        onPress={() => onIdea(text)}
                        style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: GAP,
                            minHeight: 52,
                            paddingVertical: spacing.sm,
                        }}
                    >
                        <LineSymbol name={icon} tintColor={colors.accentText} size={ICON} />
                        <ThemedText style={{ flex: 1 }}>{text}</ThemedText>
                    </CardRow>
                ))}
            </View>
            <ThemedText
                variant="footnote"
                style={{ textAlign: "center", paddingHorizontal: spacing.md }}
            >
                {t.note}
            </ThemedText>
        </View>
    );
}
