import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useState } from "react";
import { Alert, View } from "react-native";

import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { Composer, countSigns, Surface } from "@/features/chat/composer";
import { useDraft } from "@/features/chats/use-chats";
import { useDataState } from "@/features/data/data";
import {
    takeWaitingComment,
    toCommentField,
    useWaitingComments,
} from "@/features/push/waiting-comments";
import { useMessages } from "@/i18n";
import { log } from "@/platform/log";
import type { WaitingReply } from "@/platform/push-replies";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import { compose, type NamedPicture } from "@shared/compose";
import type { Person } from "@shared/mentions";
import { AI_APP_ID } from "@shared/ai-asks";
import type { TaskPage } from "@shared/task-server";

import type { EditingComment } from "./use-comment-actions";
import { whyNot } from "./use-edits";
import { useOffline, useTasks } from "./use-tasks";

const failed = (event: string) => (error: unknown) =>
    log.warn(event, { name: (error as Error).name });

/** Who can be named: those of the project, or without an answer those who wrote here. */
function useNameable({ task, comments }: TaskPage, wanted: number): Person[] {
    const tasks = useTasks();
    const offline = useOffline();
    const [members, setMembers] = useState<Person[] | null>(null);
    const known = members !== null;
    const { projectId } = task;
    useEffect(() => {
        if (!wanted || !tasks || projectId === null || known) return;
        let here = true;
        void tasks.people(projectId).then((people) => {
            if (here && people) setMembers(people);
        });
        return () => {
            here = false;
        };
    }, [wanted, tasks, projectId, offline, known]);
    return useMemo(() => {
        const all = members ?? comments.map(({ by }) => by);
        const others = all.filter((one) => one.userId && one.userId !== tasks?.me);
        return [...new Map(others.map((one) => [one.userId, one])).values()];
    }, [members, comments, tasks]);
}

/** Where a comment is written. The text stays, also on the device, until Genos has it. */
export function CommentField({
    page,
    onSent,
    editing,
    onSave,
    onStopEditing,
}: {
    page: TaskPage;
    onSent: () => void;
    /** While a comment is changed its words stand here, and the new one comes back after. */
    editing: EditingComment | null;
    onSave: (text: string, people: Person[], emoji: NamedPicture[]) => Promise<void>;
    onStopEditing: () => void;
}) {
    const words = useMessages();
    const t = words.tasks;
    const tasks = useTasks();
    const state = useDataState();
    const { id } = page.task;
    const key = `task:${id}`;
    const draft = useDraft(key);
    const [signs, setSigns] = useState(() => countSigns(draft));
    const nameable = useNameable(page, signs);
    const askable = page.asks?.supported === true;
    const aiName = words.tasks.aiAsk.name;
    const people = useMemo(
        () => (askable ? [{ userId: AI_APP_ID, name: aiName }, ...nameable] : nameable),
        [askable, aiName, nameable]
    );
    const waiting = useWaitingComments(id);
    if (state.status !== "ready" || !tasks) return null;
    const { chats } = state.data;
    if (editing) {
        return (
            <Composer
                key={editing.comment.id}
                rich
                draft={editing.text}
                named={editing.people}
                pictures={editing.emoji}
                people={people}
                onSigns={setSigns}
                placeholder={t.commentMenu.editing}
                onSend={onSave}
                refused={() => words.chat.notSaved}
                onCancel={onStopEditing}
            />
        );
    }
    const composer = (
        <Composer
            key="new"
            draft={draft}
            people={people}
            onSigns={setSigns}
            placeholder={t.comment}
            short={t.commentShort}
            onDraft={(text) => void chats.saveDraft(key, text)}
            onSend={async (text, named, emoji) => {
                const written = compose(text, named, emoji);
                if (!written) return;
                await tasks.comment(id, written.body);
                // Also when this screen was left meanwhile. What was typed since stays.
                const now = chats.get().drafts[key] ?? "";
                if (now.startsWith(text)) {
                    void chats.saveDraft(key, now.slice(text.length).trimStart());
                }
                onSent();
            }}
            refused={(error) => ({ title: t.notSent.title, body: t.notSent[whyNot(error)] })}
        />
    );
    /** It waits for a connection by itself; the person may want it back, or not at all. */
    const choose = (one: WaitingReply) =>
        Alert.alert(words.file.waiting, one.text, [
            { text: words.chat.cancel, style: "cancel" },
            {
                text: words.chat.edit,
                onPress: () =>
                    void toCommentField(chats, id, one.text)
                        .then(() => takeWaitingComment(one.id))
                        .catch(failed("push.reply_not_edited")),
            },
            {
                text: words.chat.delete,
                style: "destructive",
                onPress: () =>
                    void takeWaitingComment(one.id).catch(failed("push.reply_not_deleted")),
            },
        ]);
    return (
        <View style={{ gap: spacing.sm }}>
            {waiting.map((one) => (
                <Waiting
                    key={one.id}
                    text={one.text}
                    label={words.file.waiting}
                    onPress={() => choose(one)}
                />
            ))}
            {composer}
        </View>
    );
}

/** One that was typed in a notification and waits for a connection: as a chat shows one. */
function Waiting({ text, label, onPress }: { text: string; label: string; onPress: () => void }) {
    // On the field's own surface: what is under it scrolls behind.
    return (
        <Surface>
            <Press
                accessibilityRole="button"
                onPress={onPress}
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.sm,
                    minHeight: MIN_TOUCH,
                    paddingHorizontal: spacing.md,
                    paddingVertical: spacing.sm,
                }}
            >
                <View style={{ flex: 1, gap: spacing.xs }}>
                    <ThemedText numberOfLines={2} style={{ color: colors.textSecondary }}>
                        {text}
                    </ThemedText>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <SymbolView name="clock" size={14} tintColor={colors.textSecondary} />
                        <ThemedText variant="footnote" style={{ flexShrink: 1 }}>
                            {label}
                        </ThemedText>
                    </View>
                </View>
                <SymbolView name="ellipsis" size={18} tintColor={colors.textSecondary} />
            </Press>
        </Surface>
    );
}
