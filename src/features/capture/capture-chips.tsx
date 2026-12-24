import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { dateOf, useTimes } from "@/i18n/time";
import { choose } from "@/platform/choose";
import { useToday } from "@/platform/use-today";
import { colors, MIN_TOUCH, spacing } from "@/theme";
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
    const t = useMessages().capture;
    const times = useTimes();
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

    const dayChoices = (key: "day" | "due") =>
        nextDays(now).map((day) => ({
            title: times.coming(noonOf(day), now),
            run: () => onChange({ [key]: day }),
        }));
    const moment = (at: number) => `${times.coming(at, now)} ${times.clock(at)}`;

    const chooseReminder = () => {
        const offered = reminderTimes();
        const at = (title: string, remindAt: number | null) => ({
            title,
            run: () => onChange({ remindAt }),
        });
        choose(
            t.reminder.title,
            [
                at(t.reminder.none, null),
                at(t.reminder.minutes, offered.minutes),
                at(t.reminder.hour, offered.hour),
                at(t.reminder.hours, offered.hours),
                ...offered.mornings.map((time) => at(moment(time), time)),
            ],
            t.cancel
        );
    };
    const choosePerson = async () => {
        setBusy(true);
        const people = await capture.people();
        if (!shown.current) return;
        setBusy(false);
        // Meanwhile it may be on its way, or for another project with other people.
        if (sending.current || capture.get().project?.id !== project?.id) return;
        choose(
            t.person.title,
            people.map((person) => ({
                title: person.userId === capture.me.userId ? t.person.me : person.name,
                run: () => onChange({ person }),
            })),
            t.cancel
        );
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
                        onPress={() => choose(t.day.title, dayChoices("day"), t.cancel)}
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
                        onPress={() => chooseProject(capture, onChange, t)}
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
                        onPress={() =>
                            choose(
                                t.due.title,
                                [
                                    { title: t.due.none, run: () => onChange({ due: null }) },
                                    ...dayChoices("due"),
                                ],
                                t.cancel
                            )
                        }
                    />
                </>
            )}
        </ScrollView>
    );
}

/** A person of one project is not in every other one. */
function chooseProject(
    capture: Capture,
    onChange: (fields: Partial<CaptureDraft>) => void,
    t: ReturnType<typeof useMessages>["capture"]
) {
    const { projects } = capture.get();
    choose(
        projects.length ? t.project.title : t.noProject,
        projects.map((project) => ({
            title: project.name,
            run: () => onChange({ project, person: capture.me }),
        })),
        t.cancel
    );
}
