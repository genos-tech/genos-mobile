import { useIsFocused, useRouter } from "expo-router";
import type { SymbolViewProps } from "expo-symbols";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { LineSymbol } from "@/components/line-symbol";
import { Menu, type MenuItem } from "@/components/menu";
import { ThemedText } from "@/components/themed-text";
import { Named } from "@/features/pick/option";
import { openDay } from "@/features/pick/day";
import { openPick } from "@/features/pick/pick";
import { CaptureTagChip } from "@/features/todos/capture-tag-chip";
import { useOutsiders } from "@/features/tasks/use-outsiders";
import { useMessages } from "@/i18n";
import { dateOf, useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, icons, MIN_TOUCH, spacing, useIconScale, useLargeText } from "@/theme";
import type { Capture, CaptureDraft, CaptureProject } from "@shared/capture";

import { assignable } from "@shared/assignees";
import type { Person } from "@shared/mentions";

import { reminderTimes } from "./days";
import { noonOf } from "./use-capture";

function Chip({
    icon,
    name,
    text,
    busy = false,
    disabled,
    onPress,
    items,
}: {
    icon: SymbolViewProps["name"];
    name: string;
    text: string;
    busy?: boolean;
    disabled: boolean;
    /** A sheet for it. */
    onPress?: () => void;
    /** Or a menu, for a few. */
    items?: MenuItem[];
}) {
    const large = useLargeText();
    const shape = (
        <View
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 7,
                minHeight: MIN_TOUCH,
                paddingHorizontal: 14,
                borderRadius: MIN_TOUCH / 2,
                backgroundColor: colors.sheetFill,
            }}
        >
            {busy ? (
                <ActivityIndicator size="small" color={colors.textSecondary} />
            ) : (
                <LineSymbol name={icon} tintColor={colors.textSecondary} size={18} />
            )}
            <ThemedText
                variant="secondary"
                numberOfLines={large ? undefined : 1}
                style={{
                    maxWidth: large ? undefined : 220,
                    flexShrink: 1,
                    fontWeight: "500",
                    color: colors.text,
                }}
            >
                {text}
            </ThemedText>
        </View>
    );
    if (items) {
        return (
            <Menu label={name} value={text} items={items} disabled={disabled} testPress="reminder">
                {(pressed) => (
                    <View style={{ opacity: pressed || disabled ? 0.6 : 1 }}>{shape}</View>
                )}
            </Menu>
        );
    }
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${name}, ${text}`}
            accessibilityState={{ busy, disabled }}
            disabled={disabled || busy}
            onPress={onPress}
            style={({ pressed }) => ({
                minHeight: MIN_TOUCH,
                opacity: pressed || disabled ? 0.6 : 1,
            })}
        >
            {shape}
        </Pressable>
    );
}

/** What belongs to the text: a day, a reminder, a project, a person. */
export function CaptureChips({
    capture,
    draft,
    project,
    disabled,
    offeredTag,
    onChange,
}: {
    capture: Capture;
    draft: CaptureDraft;
    project: CaptureProject | null;
    /** The tag of the list the sheet was opened from. */
    offeredTag: number | null;
    disabled: boolean;
    onChange: (fields: Partial<CaptureDraft>) => void;
}) {
    const messages = useMessages();
    const t = messages.capture;
    const searchPeople = messages.newChat.search;
    const outsider = messages.outsider;
    const outsiders = useOutsiders(capture.me.userId);
    const times = useTimes();
    const router = useRouter();
    const scale = useIconScale();
    const large = useLargeText();
    const [busy, setBusy] = useState(false);
    const focused = useIsFocused();
    /** Also not under another sheet: a list that comes late must not come up over it. */
    const inFront = useRef(focused);
    const sending = useRef(disabled);
    useEffect(() => {
        inFront.current = focused;
        return () => {
            inFront.current = false;
        };
    }, [focused]);
    useEffect(() => {
        sending.current = disabled;
    }, [disabled]);
    const now = useToday();
    const me = draft.person?.userId === capture.me.userId;
    const moment = (at: number) => times.ahead(at, now);

    const chooseDay = () =>
        openDay(router, {
            title: t.day.title,
            day: draft.day ?? dateOf(now),
            ahead: true,
            onPick: (day) => day && onChange({ day }),
        });
    const chooseDue = () =>
        openDay(router, {
            title: t.due.title,
            day: draft.due,
            none: t.due.none,
            ahead: true,
            onPick: (due) => onChange({ due }),
        });
    // No symbols: it would be the same bell on each, and take the room of the times.
    const reminders = (): MenuItem[] => {
        const set = draft.remindAt;
        const offer = (
            title: string,
            at: (times: ReturnType<typeof reminderTimes>) => number
        ): MenuItem => ({
            title,
            // From this moment, and not from when the menu was made.
            run: () => onChange({ remindAt: at(reminderTimes()) }),
        });
        return [
            {
                title: t.reminder.none,
                chosen: set === null,
                run: () => onChange({ remindAt: null }),
            },
            // Set a while ago, it is none of the times below.
            ...(set === null ? [] : [{ title: moment(set), chosen: true, run: () => {} }]),
            offer(t.reminder.minutes, ({ minutes }) => minutes),
            offer(t.reminder.hour, ({ hour }) => hour),
            offer(t.reminder.hours, ({ hours }) => hours),
            ...reminderTimes()
                .mornings.map((at, index) => ({ at, index }))
                .filter(({ at }) => at !== set)
                .map(({ at, index }) =>
                    offer(moment(at), ({ mornings }) => mornings[index] ?? at)
                ),
        ];
    };
    /** A person of one project is not in every other one. */
    const chooseProject = () => {
        const { projects } = capture.get();
        openPick(router, {
            title: t.project.title,
            none: t.noProject,
            options: projects.map(({ id, name }) => ({
                key: String(id),
                name,
                selected: id === project?.id,
                shown: (
                    <Named
                        mark={
                            <Avatar kind="project" name={name} size={28 * scale} projectId={id} />
                        }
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
        const [members, { project: read, team }] = await Promise.all([
            capture.people(),
            project ? outsiders.read(project.id) : { project: null, team: null },
        ]);
        setBusy(false);
        if (!inFront.current) return;
        // Meanwhile it may be on its way, or for another project with other people.
        if (sending.current || capture.get().project?.id !== project?.id) return;
        const { inside, outside } = assignable(read, team, members, capture.me.userId);
        const option = (person: Person) => {
            const name = person.userId === capture.me.userId ? t.person.me : person.name;
            return {
                key: person.userId,
                name,
                selected: person.userId === (draft.person ?? capture.me).userId,
                shown: (
                    <Named
                        mark={
                            <Avatar name={person.name} size={28 * scale} userId={person.userId} />
                        }
                        name={name}
                    />
                ),
            };
        };
        openPick(router, {
            title: t.person.title,
            search: searchPeople,
            people: true,
            options: [
                ...inside.map((person) => ({
                    ...option(person),
                    // Headings only where there is somebody from outside.
                    part: outside.length ? outsider.inside : undefined,
                })),
                ...outside.map((person) => ({ ...option(person), part: outsider.mark })),
            ],
            onPick: (key) => {
                const member = inside.find((one) => one.userId === key);
                if (member) return onChange({ person: member });
                const person = outside.find((one) => one.userId === key);
                if (person && project && read) {
                    const hadText = capture.get().draft.text.trim() !== "";
                    outsiders.ask(project.id, read, person, () => {
                        // Meanwhile it may be saved, or for another project.
                        const now = capture.get();
                        if (now.project?.id !== project.id) return;
                        if (hadText && now.draft.text.trim() === "") return;
                        onChange({ person });
                    });
                }
            },
        });
    };

    if (draft.kind === "note") return null;
    return (
        <ChipsLine wraps={!large}>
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
                        items={reminders()}
                    />
                    {draft.tagId || offeredTag ? (
                        <CaptureTagChip
                            id={(draft.tagId || offeredTag)!}
                            selected={!!draft.tagId}
                            onPress={() => {
                                if (!disabled)
                                    onChange({ tagId: draft.tagId ? null : offeredTag });
                            }}
                        />
                    ) : null}
                </>
            ) : (
                <>
                    <Chip
                        icon={icons.task}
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
        </ChipsLine>
    );
}

/**
 * All of them in view, on a second line when one is not enough. At the large text sizes they stay on
 * one line that scrolls: above the keyboard there is no room for three lines.
 */
function ChipsLine({ wraps, children }: { wraps: boolean; children: ReactNode }) {
    const gaps = { gap: spacing.sm, paddingHorizontal: spacing.md };
    if (wraps) {
        return <View style={[gaps, { flexDirection: "row", flexWrap: "wrap" }]}>{children}</View>;
    }
    return (
        <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            contentContainerStyle={gaps}
        >
            {children}
        </ScrollView>
    );
}
