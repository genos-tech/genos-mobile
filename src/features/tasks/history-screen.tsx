/** What happened to a task, newest first. */
import { useEffect, useState } from "react";
import { FlatList, View } from "react-native";

import { Button } from "@/components/button";
import { TakingShape } from "@/components/loading/taking-shape";
import { Message } from "@/components/message-view";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, spacing } from "@/theme";
import type { Change, TaskPage } from "@shared/task-server";

import { effortName, priorityName, statusWord } from "./status";
import { useTasks } from "./use-tasks";

export function HistoryScreen({ id }: { id: string }) {
    const t = useMessages();
    const times = useTimes();
    const now = useToday();
    const tasks = useTasks();
    /** Undefined while asked for, false when it cannot be had. */
    const [changes, setChanges] = useState<Change[] | false>();
    const [tried, setTried] = useState(0);
    const projectId = (tasks?.get(`task:${id}`).value as TaskPage | null)?.task.projectId;
    const statuses = (tasks?.get(`task:${id}`).value as TaskPage | null)?.statuses;
    useEffect(() => {
        if (!tasks || projectId == null) return;
        let here = true;
        void tasks
            .ask((server) => server.history(id, projectId))
            .then((found) => here && setChanges(found))
            .catch(() => here && setChanges(false));
        return () => {
            here = false;
        };
    }, [tasks, id, projectId, tried]);

    if (changes === undefined) return <TakingShape shape="sheet" />;
    if (changes === false) {
        const retry = () => {
            setChanges(undefined);
            setTried(tried + 1);
        };
        return (
            <Message icon="exclamationmark.circle" title={t.error.title}>
                <Button title={t.error.retry} onPress={retry} />
            </Message>
        );
    }
    const words: Record<string, string> = t.tasks.changes;
    const valueOf = ({ action, value }: Change) => {
        if (!value) return "";
        if (action === "status_changed") {
            // In the project's own word for it, where it has one.
            const own = statuses?.find((one) => one.status === value && one.isDefault);
            return statusWord(own?.name ?? value, t);
        }
        if (action === "priority_changed") return priorityName(value, t);
        if (action === "effort_changed") return effortName(value, t);
        if (action.endsWith("date_changed")) return times.date(value.slice(0, 10));
        return value;
    };
    return (
        <FlatList
            data={changes}
            keyExtractor={(change) => String(change.id)}
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}
            ListEmptyComponent={<ThemedText variant="secondary">{t.tasks.noChanges}</ThemedText>}
            renderItem={({ item }) => {
                const what = words[item.action] ?? t.tasks.changes.other;
                const value = valueOf(item);
                return (
                    <View accessible style={{ gap: 2 }}>
                        <ThemedText>{value ? `${what}: ${value}` : what}</ThemedText>
                        <ThemedText variant="footnote" style={{ color: colors.textSecondary }}>
                            {[item.by, times.moment(item.at, now)].filter(Boolean).join(" · ")}
                        </ThemedText>
                    </View>
                );
            }}
        />
    );
}
