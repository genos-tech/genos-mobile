/**
 * What can be named while a message is written, and the list of it over the field: people and
 * mention groups after "@"; tasks, notes, group chats and projects after "#".
 */
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { ThemedText } from "@/components/themed-text";
import { type Data, useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { colors, icons, MIN_TOUCH, radius, spacing } from "@/theme";
import { AI_APP_ID } from "@shared/ai-asks";
import { chatName } from "@shared/chat-row";
import { ChatKind } from "@shared/chats";
import { format } from "@shared/format";
import type { Person } from "@shared/mentions";
import { atChoices, type Choice, type Group, hashChoices } from "@shared/naming";
import type { NoteRow } from "@shared/notes";
import type { Project } from "@shared/projects";
import type { TaskRow } from "@shared/task-server";

import type { Naming } from "./rich-field";

/** Typing pauses this long before the server is asked for tasks. */
const SEARCH_MS = 250;

const NO_PEOPLE: Person[] = [];
const NO_GROUPS: Group[] = [];
const NO_NOTES: NoteRow[] = [];
const NO_PROJECTS: Project[] = [];
const NO_TASKS: TaskRow[] = [];

/** `here`: the people of the chat. */
export function useChoices(naming: Naming | null, here: Person[]): Choice[] {
    const t = useMessages();
    const state = useDataState();
    const data: Data | null = state.status === "ready" ? state.data : null;
    const sign = naming?.sign;
    const query = naming?.query ?? "";

    const [team, setTeam] = useState(NO_PEOPLE);
    const [groups, setGroups] = useState(NO_GROUPS);
    const [notes, setNotes] = useState(NO_NOTES);
    const [projects, setProjects] = useState(NO_PROJECTS);
    const [found, setFound] = useState<{ query: string; rows: TaskRow[] }>({
        query: "",
        rows: NO_TASKS,
    });

    // Asked when a sign is typed. A failure leaves what there is.
    useEffect(() => {
        if (!sign || !data) return;
        let gone = false;
        const got =
            <T,>(set: (value: T) => void) =>
            (value: T) => {
                if (!gone) set(value);
            };
        const kept = () => {
            got(setNotes)(data.notes.get().value?.notes ?? NO_NOTES);
            got(setProjects)(data.tasks.get("projects").value ?? NO_PROJECTS);
        };
        if (sign === "@") {
            void data.team().then(got(setTeam), () => {});
            void data.groups().then(got(setGroups), () => {});
        } else {
            void data.notes.refresh().then(kept, () => {});
            void data.tasks.refresh("projects").then(kept, () => {});
        }
        return () => {
            gone = true;
        };
    }, [sign, data]);

    useEffect(() => {
        if (sign !== "#" || !query || !data) return;
        let gone = false;
        const timer = setTimeout(() => {
            data.tasks.search(query).then(
                ({ rows }) => {
                    if (!gone) setFound({ query, rows });
                },
                () => {}
            );
        }, SEARCH_MS);
        return () => {
            gone = true;
            clearTimeout(timer);
        };
    }, [sign, query, data]);

    return useMemo(() => {
        if (sign === "@") return atChoices(query, here, team, groups);
        if (sign !== "#" || !data) return [];
        const chats = data.chats
            .get()
            .chats.filter((chat) => chat.kind === ChatKind.group)
            .map((chat) => ({ id: chat.id, name: chatName(chat, data.userId, t.chats.row) }));
        // While the next letter's answer is on its way the last one stays; an answer to other
        // words, from an earlier "#", does not.
        const tasks = found.query && query.startsWith(found.query) ? found.rows : NO_TASKS;
        return hashChoices(query, { tasks, notes, chats, projects });
    }, [sign, query, here, team, groups, notes, projects, found, data, t]);
}

const SYMBOLS: Record<Exclude<Choice["kind"], "person">, SymbolViewProps["name"]> = {
    group: "person.2",
    task: icons.task,
    milestone: "flag",
    note: "doc.text",
    chat: "bubble.left.and.bubble.right",
    project: icons.task,
};

export function Choices({
    choices,
    onPick,
}: {
    choices: Choice[];
    onPick: (choice: Choice) => void;
}) {
    const t = useMessages();
    const words = t.chat.choices;
    const { height } = useWindowDimensions();
    // A list that has more ends in the middle of a row, so that one sees it goes on.
    const [row, setRow] = useState(0);
    const limit = height * 0.25;
    const whole = row ? Math.floor((limit - spacing.xs) / row - 0.5) : 0;
    const cut = whole > 0 ? spacing.xs + (whole + 0.5) * row : limit;

    const shown = (choice: Choice) => {
        if (choice.kind === "person") {
            const { name } = choice.person;
            const ai = choice.person.userId === AI_APP_ID;
            return {
                key: `person:${choice.person.userId}`,
                title: name,
                detail: ai
                    ? (choice.person.detail ?? t.tasks.aiAsk.hint)
                    : choice.outside
                      ? words.outside
                      : "",
                label: format(t.chat.mention, { name }),
            };
        }
        if (choice.kind === "group") {
            const { name, members, id } = choice.group;
            return {
                key: `group:${id}`,
                title: name,
                detail: format(words.members, { count: members }),
                label: format(t.chat.mention, { name }),
            };
        }
        const title = choice.title || words.kinds[choice.kind];
        return {
            key: `${choice.kind}:${JSON.stringify(choice.part.props)}`,
            title,
            detail: [words.kinds[choice.kind], choice.detail].filter(Boolean).join(" · "),
            label: format(words.link, { name: title }),
        };
    };

    return (
        <View
            style={{
                maxHeight: cut,
                overflow: "hidden",
                borderRadius: radius.group,
                borderCurve: "continuous",
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.separator,
                backgroundColor: colors.raised,
            }}
        >
            <ScrollView
                // The keyboard stays, and one tap is enough.
                keyboardShouldPersistTaps="always"
                contentContainerStyle={{ paddingVertical: spacing.xs }}
            >
                {choices.map((choice, at) => {
                    const { key, title, detail, label } = shown(choice);
                    return (
                        <Pressable
                            key={key}
                            accessibilityRole="button"
                            onLayout={
                                at ? undefined : (event) => setRow(event.nativeEvent.layout.height)
                            }
                            accessibilityLabel={label}
                            accessibilityHint={detail || undefined}
                            onPress={() => onPick(choice)}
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
                            {choice.kind === "person" && choice.person.userId !== AI_APP_ID ? (
                                <Avatar
                                    name={choice.person.name}
                                    size={28}
                                    userId={choice.person.userId}
                                />
                            ) : (
                                <View style={{ width: 28, alignItems: "center" }}>
                                    <SymbolView
                                        name={
                                            choice.kind === "person"
                                                ? "sparkles"
                                                : SYMBOLS[choice.kind]
                                        }
                                        tintColor={colors.accentText}
                                        size={20}
                                    />
                                </View>
                            )}
                            <View style={{ flexShrink: 1 }}>
                                <ThemedText numberOfLines={2}>{title}</ThemedText>
                                {detail ? (
                                    <ThemedText variant="footnote" numberOfLines={1}>
                                        {detail}
                                    </ThemedText>
                                ) : null}
                            </View>
                        </Pressable>
                    );
                })}
            </ScrollView>
        </View>
    );
}
