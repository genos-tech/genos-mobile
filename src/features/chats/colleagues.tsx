/** The people of the team to choose from: reading them, and one as a row. */
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";

import { LineSymbol } from "@/components/line-symbol";
import { ThemedText } from "@/components/themed-text";
import { retryData, useDataState } from "@/features/data/data";
import { colors, spacing, useLargeText } from "@/theme";
import type { Colleague } from "@shared/start-chat";

/** The people of the team, or null when they could not be read; undefined while on their way. */
export function useColleagues() {
    const state = useDataState();
    const starter = state.status === "ready" ? state.data.starter : null;
    const [attempt, setAttempt] = useState(0);
    const [answer, setAnswer] = useState<{ attempt: number; people: Colleague[] | null }>();
    useEffect(() => {
        if (!starter) return;
        let gone = false;
        const got = (people: Colleague[] | null) => {
            if (!gone) setAnswer({ attempt, people });
        };
        starter.people().then(got, () => got(null));
        return () => {
            gone = true;
        };
    }, [starter, attempt]);

    const failed = state.status === "failed" || (state.status === "ready" && !starter);
    return {
        people: failed ? null : answer?.attempt === attempt ? answer.people : undefined,
        retry() {
            if (state.status === "failed") retryData();
            else setAttempt((n) => n + 1);
        },
    };
}

/** One person, or the way to a group. With `checked`, a box to tick. */
export function ChoiceRow({
    spoken,
    picture,
    title,
    detail,
    end,
    checked,
    busy,
    disabled,
    faint,
    endBelow,
    onPress,
}: {
    spoken: string;
    picture: React.ReactNode;
    title: string;
    detail?: string;
    end: React.ReactNode;
    checked?: boolean;
    busy?: boolean;
    disabled?: boolean;
    /** It cannot be chosen now, and looks so. */
    faint?: boolean;
    /** What stands at its end is words: at a large text size they go under the others. */
    endBelow?: boolean;
    onPress: () => void;
}) {
    const below = useLargeText() && endBelow;
    return (
        <Pressable
            accessibilityRole={checked === undefined ? "button" : "checkbox"}
            accessibilityLabel={spoken}
            accessibilityState={{ checked, busy: !!busy, disabled: !!disabled }}
            disabled={disabled}
            onPress={onPress}
            style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingStart: spacing.md,
                backgroundColor: pressed ? colors.fill : colors.background,
                opacity: faint ? 0.4 : 1,
            })}
        >
            {picture}
            <View
                style={{
                    flex: 1,
                    flexDirection: below ? "column" : "row",
                    alignItems: below ? "stretch" : "center",
                    gap: spacing.sm,
                    minHeight: 56,
                    paddingVertical: spacing.sm,
                    paddingEnd: spacing.md,
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.separator,
                }}
            >
                <View style={below ? undefined : { flex: 1 }}>
                    {/* A name written right to left stays beside its picture. */}
                    <ThemedText style={{ alignSelf: "flex-start" }}>{title}</ThemedText>
                    {detail ? (
                        <ThemedText variant="footnote" style={{ color: colors.textSecondary }}>
                            {detail}
                        </ThemedText>
                    ) : null}
                </View>
                {busy ? <ActivityIndicator /> : end}
            </View>
        </Pressable>
    );
}

/** At the end of a row that can be chosen. */
export function Tick({ checked }: { checked: boolean }) {
    return (
        <LineSymbol
            name={checked ? "checkmark.circle.fill" : "circle"}
            tintColor={checked ? colors.accentText : colors.textTertiary}
            size={24}
        />
    );
}
