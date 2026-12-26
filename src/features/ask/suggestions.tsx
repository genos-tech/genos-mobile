/** The list over the field: what "@" and "#" name, and the skills after "/". */
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { Choices, useChoices } from "@/features/chat/choices";
import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";
import type { Ask, AskSkill } from "@shared/ask";
import { type AskRef, type AskSign, refOfChoice } from "@shared/ask-refs";
import { format } from "@shared/format";
import type { Person } from "@shared/mentions";
import { fits, wordsOf } from "@shared/search";

const NO_PEOPLE: Person[] = [];

export function Suggestions({
    ask,
    sign,
    query,
    onPick,
}: {
    ask: Ask | null;
    sign: AskSign;
    query: string;
    onPick: (ref: AskRef) => void;
}) {
    return sign === "/" ? (
        <Skills ask={ask} query={query} onPick={onPick} />
    ) : (
        <Named sign={sign} query={query} onPick={onPick} />
    );
}

function Named({
    sign,
    query,
    onPick,
}: {
    sign: "@" | "#";
    query: string;
    onPick: (ref: AskRef) => void;
}) {
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const [team, setTeam] = useState(NO_PEOPLE);
    // Genos is asked about anyone in the team, not only about who is in one chat.
    useEffect(() => {
        if (sign !== "@" || !data) return;
        let gone = false;
        data.team().then(
            (people) => {
                if (!gone) setTeam(people);
            },
            () => {}
        );
        return () => {
            gone = true;
        };
    }, [sign, data]);
    const choices = useChoices({ sign, query }, team);
    if (!choices.length) return null;
    return (
        <Choices
            choices={choices}
            onPick={(choice) => {
                const ref = refOfChoice(choice);
                if (ref) onPick(ref);
            }}
        />
    );
}

function Skills({
    ask,
    query,
    onPick,
}: {
    ask: Ask | null;
    query: string;
    onPick: (ref: AskRef) => void;
}) {
    const t = useMessages().ask;
    const { height } = useWindowDimensions();
    const [skills, setSkills] = useState<AskSkill[]>([]);
    useEffect(() => {
        let gone = false;
        ask?.skills().then(
            (found) => {
                if (!gone) setSkills(found);
            },
            () => {}
        );
        return () => {
            gone = true;
        };
    }, [ask]);
    const words = wordsOf(query);
    const shown = skills.filter((skill) => fits(`${skill.name} ${skill.title}`, words));
    if (!shown.length) return null;
    return (
        <View
            style={{
                maxHeight: height * 0.25,
                overflow: "hidden",
                borderRadius: radius.group,
                borderCurve: "continuous",
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.separator,
                backgroundColor: colors.raised,
            }}
        >
            <ScrollView
                keyboardShouldPersistTaps="always"
                contentContainerStyle={{ paddingVertical: spacing.xs }}
            >
                {shown.map((skill) => (
                    <Pressable
                        key={skill.id}
                        accessibilityRole="button"
                        accessibilityLabel={format(t.skill, { name: skill.title || skill.name })}
                        onPress={() =>
                            onPick({ kind: "skill", skillId: skill.id, label: skill.name })
                        }
                        style={({ pressed }) => ({
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 10,
                            minHeight: MIN_TOUCH,
                            paddingHorizontal: spacing.md,
                            paddingVertical: spacing.xs,
                            backgroundColor: pressed ? colors.fill : undefined,
                        })}
                    >
                        <View style={{ width: 28, alignItems: "center" }}>
                            <SymbolView name="bolt" tintColor={colors.accentText} size={20} />
                        </View>
                        <View style={{ flexShrink: 1 }}>
                            <ThemedText numberOfLines={1}>/{skill.name}</ThemedText>
                            {skill.title ? (
                                <ThemedText variant="footnote" numberOfLines={1}>
                                    {skill.title}
                                </ThemedText>
                            ) : null}
                        </View>
                    </Pressable>
                ))}
            </ScrollView>
        </View>
    );
}
