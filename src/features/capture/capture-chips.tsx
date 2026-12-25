import { useRouter } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView } from "react-native";

import { Avatar } from "@/components/avatar";
import { ThemedText } from "@/components/themed-text";
import { Named } from "@/features/pick/option";
import { openPick, type PickOption } from "@/features/pick/pick";
import { useMessages } from "@/i18n";
import { dateOf, useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, MIN_TOUCH, spacing, useIconScale } from "@/theme";
import type { Capture, CaptureDraft, CaptureProject } from "@shared/capture";

import { nextDays, reminderTimes } from "./days";
import { noonOf } from "./use-capture";

function Chip({
    icon,
    name,
    text,
    busy = false,
    disabled,
    onPress,
}: {
    icon: SymbolViewProps["name"];
    name: string;
    text: string;
    busy?: boolean;
    disabled: boolean;
    onPress: () => void;
}) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${name}, ${text}`}
            accessibilityState={{ busy, disabled }}
            disabled={disabled || busy}
            onPress={onPress}
            style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 7,
                minHeight: MIN_TOUCH,
                paddingHorizontal: 14,
                borderRadius: MIN_TOUCH / 2,
                backgroundColor: colors.sheetFill,
                opacity: pressed || disabled ? 0.6 : 1,
            })}
        >
            {busy ? (
                <ActivityIndicator size="small" color={colors.textSecondary} />
            ) : (
                <SymbolView name={icon} tintColor={colors.textSecondary} size={18} />
            )}
            <ThemedText
                variant="secondary"
                numberOfLines={1}
                style={{ maxWidth: 220, fontWeight: "500", color: colors.text }}
            >
                {text}
            </ThemedText>
        </Pressable>
    );
}

/** What belongs to the text: a day, a reminder, a project, a person. */
export function CaptureChips({
    capture,
    draft,
    project,
    disabled,
    onChange,
}: {
    capture: Capture;
    draft: CaptureDraft;
    project: CaptureProject | null;
    disabled: boolean;
    onChange: (fields: Partial<CaptureDraft>) => void;
}) {
    const messages = useMessages();
    const t = messages.capture;
    const searchPeople = messages.newChat.search;
    const times = useTimes();
    const router = useRouter();
    const scale = useIconScale();
    const [busy, setBusy] = useState(false);
    const shown = useRef(true);
    const sending = useRef(disabled);
    useEffect(() => {
        shown.current = true;
        return () => {
            shown.current = false;
        };
    }, []);
    useEffect(() => {
        sending.current = disabled;
    }, [disabled]);
    const now = useToday();
    const me = draft.person?.userId === capture.me.userId;
    const moment = (at: number) => times.ahead(at, now);

    /** An option that is a symbol and words: a day, a time, or none of either. */
    const plain = (
        key: string,
        icon: SymbolViewProps["name"],
        name: string,
        selected: boolean
    ): PickOption => ({
        key,
        name,
        selected,
        shown: (
            <Named
                mark={
                    <SymbolView name={icon} tintColor={colors.textSecondary} size={20 * scale} />
                }
                name={name}
            />
        ),
    });
    const chooseDay = () => {
        const chosen = draft.day ?? dateOf(now);
        openPick(router, {
            title: t.day.title,
            options: nextDays(now).map((day) =>
                plain(day, "calendar", times.coming(noonOf(day), now), day === chosen)
            ),
            onPick: (day) => onChange({ day }),
        });
    };
    const chooseDue = () =>
        openPick(router, {
            title: t.due.title,
            options: [
                plain("", "minus.circle", t.due.none, draft.due === null),
                ...nextDays(now).map((day) =>
                    plain(day, "calendar", times.coming(noonOf(day), now), day === draft.due)
                ),
            ],
            onPick: (due) => onChange({ due: due || null }),
        });
    const chooseReminder = () => {
        const offered = reminderTimes();
        const offers: [string, number | null][] = [
            [t.reminder.none, null],
            [t.reminder.minutes, offered.minutes],
            [t.reminder.hour, offered.hour],
            [t.reminder.hours, offered.hours],
            ...offered.mornings.map((time): [string, number] => [moment(time), time]),
        ];
        openPick(router, {
            title: t.reminder.title,
            options: offers.map(([name, at], index) =>
                plain(
                    String(index),
                    at === null ? "bell.slash" : "bell",
                    name,
                    at === draft.remindAt
                )
            ),
            onPick: (key) => onChange({ remindAt: offers[Number(key)]![1] }),
        });
    };
    /** A person of one project is not in every other one. */
    const chooseProject = () => {
        const { projects } = capture.get();
        openPick(router, {
            title: projects.length ? t.project.title : t.noProject,
            options: projects.map(({ id, name }) => ({
                key: String(id),
                name,
                selected: id === project?.id,
                shown: (
                    <Named
                        mark={<Avatar kind="project" name={name} size={28 * scale} />}
                        name={name}
                    />
                ),
            })),
            onPick: (key) => {
                const next = projects.find(({ id }) => String(id) === key);
                if (next) onChange({ project: next, person: capture.me });
            },
        });
    };
    const choosePerson = async () => {
        setBusy(true);
        const people = await capture.people();
        if (!shown.current) return;
        setBusy(false);
        // Meanwhile it may be on its way, or for another project with other people.
        if (sending.current || capture.get().project?.id !== project?.id) return;
        openPick(router, {
            title: t.person.title,
            search: searchPeople,
            options: people.map((person) => {
                const name = person.userId === capture.me.userId ? t.person.me : person.name;
                return {
                    key: person.userId,
                    name,
                    selected: person.userId === (draft.person ?? capture.me).userId,
                    shown: (
                        <Named
                            mark={<Avatar name={person.name} size={28 * scale} />}
                            name={name}
                        />
                    ),
                };
            }),
            onPick: (key) => {
                const person = people.find((one) => one.userId === key);
                if (person) onChange({ person });
            },
        });
    };

    if (draft.kind === "note") return null;
    return (
        <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            contentContainerStyle={{ gap: spacing.sm, paddingHorizontal: spacing.md }}
        >
            {draft.kind === "todo" ? (
                <>
                    <Chip
                        icon="calendar"
                        name={t.day.name}
                        text={times.coming(noonOf(draft.day ?? dateOf(now)), now)}
                        disabled={disabled}
                        onPress={chooseDay}
                    />
                    <Chip
                        icon="bell"
                        name={t.reminder.name}
                        text={draft.remindAt === null ? t.reminder.none : moment(draft.remindAt)}
                        disabled={disabled}
                        onPress={chooseReminder}
                    />
                </>
            ) : (
                <>
                    <Chip
                        icon="list.bullet.rectangle"
                        name={t.project.name}
                        text={project?.name ?? t.project.none}
                        disabled={disabled}
                        onPress={chooseProject}
                    />
                    <Chip
                        icon="person"
                        name={t.person.name}
                        text={me || !draft.person ? t.person.me : draft.person.name}
                        busy={busy}
                        disabled={disabled}
                        onPress={() => void choosePerson()}
                    />
                    <Chip
                        icon="calendar"
                        name={t.due.name}
                        text={
                            draft.due === null ? t.due.none : times.coming(noonOf(draft.due), now)
                        }
                        disabled={disabled}
                        onPress={chooseDue}
                    />
                </>
            )}
        </ScrollView>
    );
}
