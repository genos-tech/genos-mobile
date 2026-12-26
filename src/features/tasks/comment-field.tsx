import { useEffect, useMemo, useState } from "react";

import { Composer, countSigns } from "@/features/chat/composer";
import { useDraft } from "@/features/chats/use-chats";
import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { compose, type NamedPicture } from "@shared/compose";
import type { Person } from "@shared/mentions";
import type { TaskPage } from "@shared/task-server";

import type { EditingComment } from "./use-comment-actions";
import { whyNot } from "./use-edits";
import { useOffline, useTasks } from "./use-tasks";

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
    const people = useNameable(page, signs);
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
    return (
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
}
