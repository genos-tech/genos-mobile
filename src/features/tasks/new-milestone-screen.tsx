/** A new milestone of a project: its name, and if wanted a due date and a sprint. */
import { LineSymbol } from "@/components/line-symbol";
import { Stack, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Alert, ScrollView, View } from "react-native";

import { confirmButton } from "@/components/confirm-button";
import { MenuRow } from "@/components/menu-row";
import { CardRow } from "@/components/rows";
import { TextField } from "@/components/text-field";
import { ThemedText } from "@/components/themed-text";
import { openScreen } from "@/features/links/open-address";
import { openDay } from "@/features/pick/day";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors, spacing, useLargeText } from "@/theme";
import { ApiError } from "@shared/api";
import { dayOf, sprintsAhead } from "@shared/task-list";

import { Line } from "./task-list";
import { useOffline, usePage, useTasks } from "./use-tasks";

export function NewMilestoneScreen({
    projectId,
    sprintId,
}: {
    projectId: number;
    /** Chosen when it is opened from a sprint. */
    sprintId: number | null;
}) {
    const t = useMessages();
    const words = t.tasks.plan;
    const router = useRouter();
    const times = useTimes();
    const today = useToday();
    const tasks = useTasks();
    const offline = useOffline();
    const plan = usePage(`plan:${projectId}`);
    const sprints = sprintsAhead(plan.value?.sprints ?? [], today);
    const sprinting = !!plan.value?.sprints.length;
    const [title, setTitle] = useState("");
    const [due, setDue] = useState<string | null>(null);
    const [chosen, setChosen] = useState(sprintId);
    const [busy, setBusy] = useState(false);
    const sending = useRef(false);
    const large = useLargeText();
    const name = title.trim();
    const sprint = sprints.find((one) => one.id === chosen) ?? null;

    const create = async () => {
        if (!tasks || !name || sending.current) return;
        sending.current = true;
        setBusy(true);
        try {
            const id = await tasks.addMilestone(projectId, {
                title: name,
                due,
                sprintId: sprint?.id ?? null,
            });
            haptics.success();
            // The sheet goes, and what was made is shown.
            router.back();
            if (id) openScreen({ screen: "task", id });
        } catch (error) {
            // The sheet stays, with what was typed.
            // At the plan's limit, the words a new task gets there.
            const full = error instanceof ApiError && error.limitReached;
            const why =
                error instanceof ApiError && error.kind === "offline"
                    ? "offline"
                    : error instanceof ApiError && error.fromApi
                      ? "refused"
                      : "failed";
            Alert.alert(words.notCreated, full ? t.capture.limit : t.tasks.notChanged[why]);
            sending.current = false;
            setBusy(false);
        }
    };
    const ready = !!name && !busy && !offline;
    useTestPress("milestone-name", () => setTitle(words.sample));

    return (
        <>
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button
                    {...confirmButton(!ready)}
                    accessibilityLabel={words.create}
                    onPress={() => void create()}
                >
                    {words.create}
                </Stack.Toolbar.Button>
            </Stack.Toolbar>
            <ScrollView
                contentInsetAdjustmentBehavior="automatic"
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}
            >
                {offline ? <Line text={words.needsConnection} /> : null}
                <TextField
                    label={words.name}
                    value={title}
                    onChangeText={setTitle}
                    autoFocus
                    returnKeyType="done"
                    editable={!busy}
                    maxLength={200}
                />
                {/* The card has the screen's margin of its own. */}
                <View style={{ marginHorizontal: -spacing.md }}>
                    <CardRow
                        first
                        last={!sprinting}
                        onSheet
                        label={`${words.due}, ${due ? times.date(due) : words.none}`}
                        onPress={() =>
                            openDay(router, {
                                title: words.due,
                                day: due,
                                none: words.none,
                                ahead: true,
                                onPick: setDue,
                            })
                        }
                        style={{
                            flexDirection: large ? "column" : "row",
                            alignItems: large ? "flex-start" : "center",
                            justifyContent: "space-between",
                            columnGap: spacing.md,
                            minHeight: 52,
                            paddingVertical: spacing.sm,
                        }}
                    >
                        <ThemedText>{words.due}</ThemedText>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <ThemedText style={{ color: colors.textSecondary }}>
                                {due ? times.coming(dayOf(due), today) : words.none}
                            </ThemedText>
                            <LineSymbol
                                name="chevron.up.chevron.down"
                                tintColor={colors.textTertiary}
                                size={12}
                            />
                        </View>
                    </CardRow>
                    {/* Only where the project has sprints. */}
                    {sprinting ? (
                        <MenuRow
                            place={{ first: false, last: true }}
                            onSheet
                            name={words.sprint}
                            value={sprint?.name ?? words.none}
                            items={[
                                {
                                    title: words.none,
                                    chosen: !sprint,
                                    run: () => setChosen(null),
                                },
                                ...sprints.map((one) => ({
                                    title: one.name,
                                    chosen: one.id === sprint?.id,
                                    run: () => setChosen(one.id),
                                })),
                            ]}
                        />
                    ) : null}
                </View>
            </ScrollView>
        </>
    );
}
