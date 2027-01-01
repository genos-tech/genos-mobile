/** What the person does with the open note: asked, done, and said if it did not work. */
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Alert } from "react-native";

import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { shareTextFile } from "@/platform/share-text";
import { useTestPress } from "@/platform/test-press";
import { working } from "@/features/working/working";
import { format } from "@shared/format";
import type { NoteKind } from "@shared/links";
import {
    factsFromLists,
    fileNameOf,
    hasSubNotes,
    type NoteFacts,
    noteProblem,
    rightsOfNote,
} from "@shared/note-actions";

import { useImportFile } from "./import-file";
import { useNotes } from "./use-notes";

export function useNoteActions(kind: NoteKind, id: string) {
    const t = useMessages();
    const words = t.notes.file;
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const lists = useNotes().page.value;
    const importFile = useImportFile();
    const [told, setTold] = useState<NoteFacts | null>(null);
    const busy = useRef(false);
    const front = useRef(false);
    const [deleting, setDeleting] = useState(false);

    // Also on the way back: it may have been moved meanwhile.
    useFocusEffect(
        useCallback(() => {
            front.current = true;
            void data?.noteActions
                .facts(kind, id)
                .then((facts) => front.current && setTold(facts))
                // Without an answer the menu has what the lists say, or nothing.
                .catch(() => {});
            return () => {
                front.current = false;
            };
        }, [data, kind, id])
    );
    const facts = told ?? factsFromLists(lists, kind, id);
    const rights = facts ? rightsOfNote(kind, facts, lists) : null;
    const title = facts?.title || t.notes.untitled;

    async function run(work: () => Promise<unknown>) {
        if (busy.current) return;
        busy.current = true;
        try {
            await work();
        } catch (error) {
            haptics.error();
            Alert.alert(words.problem[noteProblem(error)]);
        } finally {
            busy.current = false;
        }
    }

    /** Asked of the server's lists: the device's can be old. Null, and said, when it cannot. */
    async function freeToDelete(): Promise<boolean> {
        const now = await working("working", async () => data?.notes.anew());
        if (!now) Alert.alert(words.problem.offline);
        else if (hasSubNotes(now, kind, id)) Alert.alert(words.problem.subNotes);
        else return true;
        return false;
    }

    function ask() {
        Alert.alert(format(words.deleteTitle, { name: title }), words.deleteBody, [
            { text: t.notes.folder.cancel, style: "cancel" },
            {
                text: words.delete,
                style: "destructive",
                onPress: () =>
                    void run(async () => {
                        setDeleting(true);
                        try {
                            // The question may have stood for a while.
                            if (!(await freeToDelete())) return;
                            await working("deleting", async () =>
                                data?.noteActions.remove(kind, id)
                            );
                            haptics.success();
                            // The device's copy goes too: the server has none any more.
                            void data?.noteCopies.refresh(kind, id);
                            // Not the screen under it, when the person has left this one.
                            if (!front.current) return;
                            if (router.canGoBack()) router.back();
                            else router.replace("/notes");
                        } finally {
                            setDeleting(false);
                        }
                    }),
            },
        ]);
    }

    function remove() {
        haptics.selection();
        void run(async () => {
            if (await freeToDelete()) ask();
        });
    }

    const share = () =>
        void run(async () => {
            haptics.selection();
            const out = await working("preparing", async () =>
                data?.noteActions.markdown(kind, id)
            );
            if (out) await shareTextFile(fileNameOf(out.title || title), out.markdown);
        });

    // For the pictures: what deleting a note asks.
    useTestPress("note-delete", rights?.remove ? remove : null);

    return {
        rights,
        move: () => router.push(`/move-note?id=${encodeURIComponent(id)}`),
        share,
        // No list is on the screen here that could say it.
        importBeside: () => void importFile.run(facts?.folder ?? null, true),
        importing: importFile.importing,
        remove,
        deleting,
    };
}
