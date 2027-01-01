/**
 * "Import a file": a Markdown, text or HTML file from the Files app becomes a note in the folder
 * that is open, named after the file, and opens.
 *
 * The entry of a "+" menu is an element and not a component: a native menu takes only its own
 * actions as children. A list adds it with `{importFile.action(folder)}`.
 */
import { Stack } from "expo-router";
import { useSyncExternalStore } from "react";
import { Alert } from "react-native";

import { useDataState } from "@/features/data/data";
import { openScreen } from "@/features/links/open-address";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { bytesOf, discard, keepPicked, pickFiles, sizeOf } from "@/platform/pick";
import { working } from "@/features/working/working";
import { format } from "@shared/format";
import { mostBytes, noteProblem, NoteRefused } from "@shared/note-actions";

let importing = false;
const listeners = new Set<() => void>();
function busy(on: boolean) {
    importing = on;
    listeners.forEach((listener) => listener());
}
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};

export function useImportFile() {
    const words = useMessages().notes;
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const on = useSyncExternalStore(subscribe, () => importing);

    /**
     * `folder`: null for the top of My Notes. `over`: no list is there to say that a note is being
     * made.
     */
    async function run(folder: number | null, over = false) {
        if (!data || importing) return;
        haptics.selection();
        busy(true);
        const release = keepPicked();
        try {
            const picked = await pickFiles();
            if (!picked.length) return;
            const team =
                data.notes.get().value?.folders.find((one) => one.id === folder)?.section ===
                "team";
            const made: string[] = [];
            const failed: string[] = [];
            const send = async () => {
                for (const one of picked) {
                    try {
                        // A folder, or a document that is one.
                        if (one.mime && sizeOf(one.uri) > mostBytes(one.name)) {
                            throw new NoteRefused("tooLarge");
                        }
                        const bytes = one.mime ? await bytesOf(one.uri) : new Uint8Array(1);
                        made.push(
                            await data.noteActions.importFile(
                                { name: one.name, bytes },
                                words.untitled,
                                folder,
                                team
                            )
                        );
                    } catch (error) {
                        failed.push(
                            `${format(words.file.named, { name: one.name })} ${words.file.problem[noteProblem(error)]}`
                        );
                    } finally {
                        discard(one.uri);
                    }
                }
            };
            await (over ? working("creating", send) : send());
            if (failed.length) {
                haptics.error();
                Alert.alert(words.file.importFailed, failed.join("\n"));
            } else haptics.success();
            if (made.length === 1 && picked.length === 1) {
                openScreen({ screen: "note", id: made[0]!, kind: "personal" });
            }
        } catch {
            haptics.error();
            Alert.alert(words.file.importFailed, words.file.problem.failed);
        } finally {
            release();
            busy(false);
        }
    }

    return {
        /** A file is on its way: the list says that a note is being made. */
        importing: on,
        run,
        action: (folder: number | null) =>
            data ? (
                <Stack.Toolbar.MenuAction
                    icon="square.and.arrow.down"
                    onPress={() => void run(folder)}
                >
                    {words.file.import}
                </Stack.Toolbar.MenuAction>
            ) : null,
    };
}
