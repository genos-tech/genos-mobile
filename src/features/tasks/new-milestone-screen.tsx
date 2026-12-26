/** A new milestone of a project: its name, and if wanted a due date and a sprint. */
import { Stack, useRouter } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useRef, useState } from "react";
import { Alert, ScrollView, View } from "react-native";

import { Menu } from "@/components/menu";
import { Press } from "@/components/press";
import { TextField } from "@/components/text-field";
import { ThemedText } from "@/components/themed-text";
import { openScreen } from "@/features/links/open-address";
import { openDay } from "@/features/pick/day";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors, MIN_TOUCH, radius, spacing, useIconScale } from "@/theme";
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
    const [title, setTitle] = useState("");
    const [due, setDue] = useState<string | null>(null);
    const [chosen, setChosen] = useState(sprintId);
    const [busy, setBusy] = useState(false);
    const sending = useRef(false);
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
            const why =
                error instanceof ApiError && error.kind === "offline"
                    ? "offline"
                    : error instanceof ApiError && error.fromApi
                      ? "refused"
                      : "failed";
            Alert.alert(words.notCreated, t.tasks.notChanged[why]);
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
                    variant="prominent"
                    accessibilityLabel={words.create}
                    disabled={!ready}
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
                <View>
                    <Press
                        accessibilityRole="button"
                        accessibilityLabel={words.due}
                        accessibilityValue={{ text: due ? times.date(due) : words.none }}
                        onPress={() =>
                            openDay(router, {
                                title: words.due,
                                day: due,
                                none: words.none,
                                ahead: true,
                                onPick: setDue,
                            })
                        }
                    >
                        <Field
                            icon="calendar"
                            label={words.due}
                            value={due ? times.coming(dayOf(due), today) : words.none}
                        />
                    </Press>
                    <Menu
                        label={words.sprint}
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
                    >
                        <Field
                            icon="arrow.triangle.2.circlepath"
                            label={words.sprint}
                            value={sprint?.name ?? words.none}
                        />
                    </Menu>
                </View>
            </ScrollView>
        </>
    );
}

function Field({
    icon,
    label,
    value,
}: {
    icon: SymbolViewProps["name"];
    label: string;
    value: string;
}) {
    const scale = useIconScale();
    return (
        <View
            style={{
                minHeight: MIN_TOUCH + spacing.xs,
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                // A wrapped row places its lines at the top of the least height without this.
                alignContent: "center",
                gap: spacing.sm,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.sm,
                marginBottom: spacing.xs,
                borderRadius: radius.rows,
                backgroundColor: colors.surface,
            }}
        >
            <SymbolView name={icon} tintColor={colors.textSecondary} size={18 * scale} />
            <ThemedText style={{ flexGrow: 1 }}>{label}</ThemedText>
            <ThemedText style={{ color: colors.accentText }}>{value}</ThemedText>
        </View>
    );
}
