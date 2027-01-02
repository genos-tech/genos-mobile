/** "All details" of a task: every field that the head of the page does not already show. */
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { ReactNode } from "react";
import { ActivityIndicator, I18nManager, View } from "react-native";

import { Menu, type MenuItem } from "@/components/menu";
import { CardRow, placeOf, type Place } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { openScreen } from "@/features/links/open-address";
import { useLanguage, useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, spacing, useIconScale, useLargeText } from "@/theme";
import { format } from "@shared/format";
import { dayOf } from "@shared/task-list";
import type { TaskPage } from "@shared/task-server";

import { taskRuleWords } from "./repeat-words";
import { EffortDot, effortName, PriorityBars, priorityName } from "./status";
import { TagChips } from "./tag-chip";
import type { useCustomFields } from "./use-custom-fields";
import { useEdits } from "./use-edits";
import { type Relation, useRelations } from "./use-relations";
import { useOpenRepeat } from "./use-repeat-sheet";
import type { useTaskActions } from "./use-task-actions";

const RELATION_ICON: Record<Relation, SymbolViewProps["name"]> = {
    milestone: "flag",
    parent: I18nManager.isRTL ? "arrow.turn.right.up" : "arrow.turn.left.up",
    blockedBy: "nosign",
    blocking: "hand.raised",
};

export function TaskDetails({
    page: { task, statuses },
    more: own,
    custom,
    effortShown,
}: {
    page: TaskPage;
    /** Not in a project that does not use it. */
    effortShown: boolean;
    /** The fields a project added. */
    custom: ReturnType<typeof useCustomFields>;
    /** What this person has set on it. */
    more: ReturnType<typeof useTaskActions>["rows"];
}) {
    const t = useMessages();
    const times = useTimes();
    const today = useToday();
    const scale = useIconScale();
    const language = useLanguage();
    const edit = useEdits({ task, statuses });
    const openRepeat = useOpenRepeat(task, edit);
    const relations = useRelations(task);
    const { repeat } = task;
    const earlier = openRepeat ? repeat?.earlierOpen : null;
    // In the words a due date has, without its warning colours: a start is never late.
    const start = task.start ? times.coming(dayOf(task.start), today) : null;
    const fields: Field[] = [
        ...(task.collaborators
            ? [
                  {
                      name: t.tasks.collaborators,
                      value:
                          task.collaborators.map((one) => one.name).join(", ") || t.tasks.nobody,
                      quiet: !task.collaborators.length,
                      mark: null,
                      choose: edit.collaborators ?? edit.sayOffline,
                      busy: edit.asking === "collaborators",
                  },
              ]
            : []),
        ...(task.start !== undefined
            ? [
                  {
                      name: t.tasks.start,
                      value: start ?? t.tasks.nothing,
                      quiet: !start,
                      mark: start ? <Mark icon="calendar" /> : null,
                      choose: edit.start,
                  },
              ]
            : []),
        ...(openRepeat
            ? [
                  {
                      name: t.taskRepeat.name,
                      value: !repeat
                          ? t.tasks.nothing
                          : repeat.paused
                            ? t.taskRepeat.paused
                            : taskRuleWords(t, language, repeat),
                      quiet: !repeat || repeat.paused,
                      mark: repeat ? (
                          <Mark icon={repeat.paused ? "pause.circle" : "repeat"} />
                      ) : null,
                      choose: openRepeat,
                  },
              ]
            : []),
        ...(earlier?.taskId
            ? [
                  {
                      name: t.taskRepeat.earlier,
                      value: format(t.taskRepeat.earlierOpen, { count: earlier.count }),
                      color: colors.warn,
                      mark: null,
                      open: () => openScreen({ screen: "task", id: earlier.taskId! }),
                  },
              ]
            : []),
        {
            name: t.tasks.priority,
            value: task.priority ? priorityName(task.priority, t) : t.tasks.nothing,
            quiet: !task.priority,
            mark: task.priority ? (
                <PriorityBars priority={task.priority} scale={1.25 * scale} />
            ) : null,
            choose: edit.offline ? edit.sayOffline : undefined,
            menu: edit.offline
                ? undefined
                : { items: edit.priorityItems, testPress: "task-priority" },
        },
        ...(effortShown
            ? [
                  {
                      name: t.tasks.effort,
                      value: task.effort ? effortName(task.effort, t) : t.tasks.nothing,
                      quiet: !task.effort,
                      mark: task.effort ? (
                          <EffortDot effort={task.effort} size={11 * scale} />
                      ) : null,
                      choose: edit.offline ? edit.sayOffline : undefined,
                      menu: edit.offline
                          ? undefined
                          : { items: edit.effortItems, testPress: "task-effort" },
                  },
              ]
            : []),
        ...(task.tags
            ? [
                  {
                      name: t.tasks.tags,
                      value: task.tags.map((tag) => tag.name).join(", ") || t.tasks.nothing,
                      quiet: !task.tags.length,
                      mark: null,
                      shown: task.tags.length ? <TagChips tags={task.tags} /> : undefined,
                      choose: edit.tags ?? edit.sayOffline,
                      busy: edit.asking === "tags",
                  },
              ]
            : []),
        ...relations.map(({ kind, name, refs, items, add }) => ({
            name,
            value: refs.map((one) => one.title).join(", ") || t.tasks.nothing,
            quiet: !refs.length,
            mark: refs.length ? <Mark icon={RELATION_ICON[kind]} /> : null,
            choose: refs.length ? undefined : edit.offline ? edit.sayOffline : add,
            menu: refs.length && !edit.offline ? { items, testPress: `task-${kind}` } : undefined,
            // Without a connection a tap still leads to what is named.
            open:
                refs.length && edit.offline
                    ? () => openScreen({ screen: "task", id: refs[0]!.id })
                    : undefined,
        })),
        ...custom.map(({ field, value, empty, tags, change }) => ({
            name: field.name,
            value,
            quiet: empty,
            mark: null,
            shown: tags.length ? <TagChips tags={tags} /> : undefined,
            choose: change,
        })),
        ...own.map(({ name, value, icon, choose }) => ({
            name,
            value,
            mark: <Mark icon={icon} />,
            choose,
        })),
    ];
    return (
        <View>
            {fields.map((field, index) => (
                <FieldRow
                    key={`${field.name}:${index}`}
                    field={field}
                    {...placeOf(index, fields.length)}
                />
            ))}
        </View>
    );
}

function Mark({ icon }: { icon: SymbolViewProps["name"] }) {
    return <SymbolView name={icon} tintColor={colors.textSecondary} size={17 * useIconScale()} />;
}

interface Field {
    name: string;
    value: string;
    /** Nothing is set. */
    quiet?: boolean;
    /** Drawn in place of the words of the value, which are still what is read out. */
    shown?: ReactNode;
    color?: typeof colors.text;
    mark: ReactNode;
    /** Leads to another screen. */
    open?: () => void;
    /** Another value can be chosen. */
    choose?: () => void;
    /** Another value can be chosen from a menu at the row. */
    menu?: { items: MenuItem[]; testPress: string };
    /** What is asked for before that is on its way. */
    busy?: boolean;
}

/** What it is and its value: next to each other where there is room, else below each other. */
function FieldRow({ field, first, last }: { field: Field } & Place) {
    const large = useLargeText();
    const scale = useIconScale();
    const { name, value, shown, quiet, color, mark, open, choose, menu, busy } = field;
    const row = (held?: boolean) => (
        <CardRow
            first={first}
            last={last}
            held={held}
            label={`${name}, ${value}`}
            onPress={open ?? choose}
            busy={busy}
            style={{
                flexDirection: large ? "column" : "row",
                flexWrap: large ? "nowrap" : "wrap",
                alignItems: large ? "flex-start" : "center",
                alignContent: "center",
                justifyContent: "space-between",
                columnGap: spacing.md,
                rowGap: 4,
                minHeight: 48,
                paddingVertical: 10,
            }}
        >
            <ThemedText>{name}</ThemedText>
            <View
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 7,
                    flexShrink: 1,
                }}
            >
                {mark}
                {shown ?? (
                    <ThemedText
                        style={{
                            flexShrink: 1,
                            color: color ?? (quiet ? colors.textTertiary : colors.textSecondary),
                        }}
                    >
                        {value}
                    </ThemedText>
                )}
                {busy ? (
                    <ActivityIndicator size="small" color={colors.textSecondary} />
                ) : open || choose || menu ? (
                    <SymbolView
                        name={open ? "chevron.forward" : "chevron.up.chevron.down"}
                        tintColor={colors.textTertiary}
                        size={13 * scale}
                    />
                ) : null}
            </View>
        </CardRow>
    );
    if (!menu) return row();
    return (
        <Menu label={name} value={value} items={menu.items} testPress={menu.testPress}>
            {row}
        </Menu>
    );
}
