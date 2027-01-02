/** Who can join a group or a project: one question with its answers, the chosen one ticked. */
import { View } from "react-native";

import { ROW_START } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { Card, ChoiceRow } from "@/features/safety/sheet-parts";
import { useMessages } from "@/i18n";
import { spacing } from "@/theme";

export function PrivacyCard({
    isPrivate,
    isHidden,
    fixed,
    atMostAsked,
    busy,
    onChange,
}: {
    isPrivate: boolean;
    isHidden: boolean;
    /** It stays private. */
    fixed?: boolean;
    /** For what is not there yet: it can be hidden once it is. */
    atMostAsked?: boolean;
    busy: boolean;
    onChange: (next: { isPrivate: boolean; isHidden: boolean }) => void;
}) {
    const words = useMessages().chatPage.manage.join;
    const chosen = !isPrivate ? "anyone" : isHidden ? "invited" : "ask";
    const answers = [
        ...(fixed ? [] : [{ key: "anyone", title: words.anyone, hint: undefined } as const]),
        { key: "ask", title: words.ask, hint: words.askHint } as const,
        ...(atMostAsked
            ? []
            : [{ key: "invited", title: words.invited, hint: words.invitedHint } as const]),
    ];
    return (
        <View accessibilityRole="radiogroup" style={{ gap: spacing.sm }}>
            <ThemedText
                variant="secondary"
                accessibilityRole="header"
                style={{ paddingHorizontal: ROW_START }}
            >
                {words.title}
            </ThemedText>
            <Card>
                {answers.map(({ key, title, hint }, index) => (
                    <ChoiceRow
                        key={key}
                        first={index === 0}
                        title={title}
                        hint={hint}
                        chosen={key === chosen}
                        disabled={busy}
                        onPress={() =>
                            onChange({ isPrivate: key !== "anyone", isHidden: key === "invited" })
                        }
                    />
                ))}
            </Card>
        </View>
    );
}
