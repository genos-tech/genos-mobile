/** The milestones and the running sprint of a project, as rows of the project's list. */
import { SymbolView } from "expo-symbols";
import { View } from "react-native";

import { FoldRow } from "@/components/fold-row";
import { CardRow, type Place, placeOf } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { EmojiText, useSpokenEmoji } from "@/features/emoji/emoji-text";
import { openScreen } from "@/features/links/open-address";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, spacing, useIconScale } from "@/theme";
import { format } from "@shared/format";
import { dayOf, milestonesOf, statusName, statusRow } from "@shared/task-list";
import type { CustomStatus, Milestone, Sprint } from "@shared/task-server";

import { dueText, StatusIcon, tintOf, statusWord } from "./status";
import type { ListRow } from "./task-list";

const ICON = 24;
const GAP = 12;

export function Bar({ closed, total }: { closed: number; total: number }) {
    return (
        <View
            style={{
                height: 5,
                borderRadius: 3,
                backgroundColor: colors.fill2,
                overflow: "hidden",
            }}
        >
            <View
                style={{
                    width: `${total ? (100 * closed) / total : 0}%`,
                    height: "100%",
                    backgroundColor: colors.ok,
                }}
            />
        </View>
    );
}

function MilestoneLine({
    milestone,
    names,
    first,
    last,
}: Place & { milestone: Milestone; names: CustomStatus[] | undefined }) {
    const t = useMessages();
    const times = useTimes();
    const today = useToday();
    const scale = useIconScale();
    const spokenOf = useSpokenEmoji();
    const { closed, total, title, status } = milestone;
    const due = dueText(milestone, today, times, t);
    const done = format(t.tasks.plan.done, { closed, total });
    const label = [
        title,
        statusWord(statusName(milestone, names), t),
        done,
        due ? format(t.tasks.said.due, { day: due.text }) : "",
    ];
    return (
        <CardRow
            first={first}
            last={last}
            indent={ICON * scale + GAP}
            label={spokenOf(label.filter(Boolean).join(". "))}
            onPress={() => openScreen({ screen: "task", id: milestone.taskId })}
            style={{ flexDirection: "row", gap: GAP, paddingVertical: 11 }}
        >
            <View style={{ width: ICON * scale, alignItems: "center" }}>
                <StatusIcon
                    status={status}
                    size={ICON * scale}
                    tint={tintOf(statusRow(milestone, names))}
                />
            </View>
            <View style={{ flex: 1, gap: 6 }}>
                <EmojiText style={{ fontWeight: "500" }} text={title} />
                <Bar closed={closed} total={total} />
                <View
                    style={{
                        flexDirection: "row",
                        flexWrap: "wrap",
                        justifyContent: "space-between",
                        columnGap: spacing.md,
                    }}
                >
                    <ThemedText
                        variant="footnote"
                        style={{ color: colors.textSecondary, fontVariant: ["tabular-nums"] }}
                    >
                        {done}
                    </ThemedText>
                    {due ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                            <SymbolView name="calendar" tintColor={due.color} size={14 * scale} />
                            <ThemedText variant="footnote" style={{ color: due.color }}>
                                {due.text}
                            </ThemedText>
                        </View>
                    ) : null}
                </View>
            </View>
        </CardRow>
    );
}

/** The open ones, and the finished ones behind a row. */
export function milestoneRows(
    list: Milestone[],
    names: CustomStatus[] | undefined,
    unfolded: boolean,
    fold: { text: (count: number) => string; toggle: () => void }
): ListRow[] {
    const { open, closed } = milestonesOf(list);
    const lines = (some: Milestone[]): ListRow[] =>
        some.map((milestone, index) => ({
            key: `milestone:${milestone.id}`,
            shown: (
                <MilestoneLine
                    milestone={milestone}
                    names={names}
                    {...placeOf(index, some.length)}
                />
            ),
        }));
    return [
        ...lines(open),
        ...(closed.length
            ? [
                  {
                      key: "milestones:fold",
                      shown: (
                          <FoldRow
                              text={fold.text(closed.length)}
                              open={unfolded}
                              onToggle={fold.toggle}
                          />
                      ),
                  },
              ]
            : []),
        ...(unfolded ? lines(closed) : []),
    ];
}

/** The sprint's name and days, and how much of its milestones is done. */
export function SprintHead({ sprint, milestones }: { sprint: Sprint; milestones: Milestone[] }) {
    const t = useMessages().tasks.plan;
    const times = useTimes();
    const today = useToday();
    const closed = milestones.reduce((sum, one) => sum + one.closed, 0);
    const total = milestones.reduce((sum, one) => sum + one.total, 0);
    const days = `${times.coming(dayOf(sprint.start), today)} – ${times.coming(dayOf(sprint.end), today)}`;
    const done = format(t.done, { closed, total });
    return (
        <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={[sprint.name, days, total ? done : ""].filter(Boolean).join(". ")}
            style={{ paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: 6 }}
        >
            <ThemedText variant="title3">{sprint.name}</ThemedText>
            <ThemedText variant="footnote" style={{ color: colors.textSecondary }}>
                {total ? `${days} · ${done}` : days}
            </ThemedText>
            {total ? <Bar closed={closed} total={total} /> : null}
        </View>
    );
}
