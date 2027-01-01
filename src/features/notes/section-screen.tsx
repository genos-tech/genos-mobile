/** One section of the notes, or one folder in it. */
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo } from "react";

import { Message, MessageView } from "@/components/message-view";
import { placeOf } from "@/components/rows";
import { useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { rightsOf } from "@shared/note-folders";
import { isSection, type Section, shelfOf } from "@shared/notes";

import { useImportFile } from "./import-file";
import { type ListRow, NoteList, noteRows } from "./note-list";
import { useFolderActions } from "./use-folder-actions";
import { useNotes } from "./use-notes";
import { useNotesPlace } from "./use-notes-place";

export function SectionScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const { section, folder, kept } = useLocalSearchParams<{
        section: string;
        folder?: string;
        kept?: string;
    }>();
    if (isSection(section)) {
        const id = folder && /^\d+$/.test(folder) ? Number(folder) : null;
        return <Shelf section={section} folder={id} kept={kept === "1"} onReady={onReady} />;
    }
    return (
        <>
            <Stack.Screen options={{ title: "" }} />
            <MessageView title={t.notFound.title} body={t.notFound.body} />
        </>
    );
}

function Shelf({
    section,
    folder,
    kept,
    onReady,
}: {
    section: Section;
    folder: number | null;
    /** Opened because it was open when the app was left. */
    kept: boolean;
    onReady?: () => void;
}) {
    const t = useMessages();
    const shown = useNotes();
    const { value, status } = shown.page;
    const ready = status === "ready";
    const here = value?.folders.find((one) => one.id === folder && one.section === section);
    // A folder that was deleted meanwhile, not one that is only not loaded yet.
    const gone = ready && folder !== null && !here;
    useNotesPlace(section, folder, gone, kept);
    const { can, making, newNote, newFolder, actionsFor } = useFolderActions();
    const importFile = useImportFile();
    // Notes of tasks and chats, and shared ones, are not filed by the person.
    const ours = section === "mine" || section === "team" ? section : null;
    const adds = can && ours && !gone && (folder === null || (here && rightsOf(here).add));
    // A team's notes stand in folders: at its top there is only a new folder.
    const takesNote = folder !== null || ours === "mine";
    const menu = here ? actionsFor(here, () => router.back()) : [];
    // For the pictures: what deleting a folder asks.
    useTestPress("folder-delete", menu.find(({ key }) => key === "delete")?.run ?? null);

    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const listed = useMemo((): ListRow[] => {
        if (!value || gone) return [];
        const shelf = shelfOf(value, section, folder);
        const named = section !== "mine" && section !== "team";
        return [
            ...shelf.folders.map((one, index) => ({
                key: `folder:${one.id}`,
                icon: "folder" as const,
                name: one.name,
                count: one.count,
                section,
                folder: one.id,
                ...placeOf(index, shelf.folders.length),
            })),
            ...(shelf.folders.length && shelf.notes.length
                ? [{ key: "notes", heading: t.tabs.notes }]
                : []),
            // In a folder, every note would say the name of that folder.
            ...noteRows(shelf.notes, (note) => (named ? note.place : "")),
        ];
    }, [value, gone, section, folder, t]);
    // Made at every draw, so that a menu says what is starred now.
    const rows = listed.map((row): ListRow => {
        if (!("folder" in row) || !value) return row;
        const one = value.folders.find((known) => known.id === row.folder);
        return one ? { ...row, actions: actionsFor(one) } : row;
    });

    return (
        <>
            <Stack.Screen options={{ title: here?.name ?? t.notes.sections[section] }} />
            {adds || menu.length ? (
                <Stack.Toolbar placement="right">
                    {menu.length ? (
                        <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel={t.tasks.more}>
                            {menu.map(({ key, title, icon, destructive, run }) => (
                                <Stack.Toolbar.MenuAction
                                    key={key}
                                    icon={icon}
                                    destructive={destructive}
                                    onPress={run}
                                >
                                    {title}
                                </Stack.Toolbar.MenuAction>
                            ))}
                        </Stack.Toolbar.Menu>
                    ) : null}
                    {adds ? (
                        <Stack.Toolbar.Menu icon="plus" accessibilityLabel={t.notes.folder.add}>
                            {takesNote ? (
                                <Stack.Toolbar.MenuAction
                                    icon="doc.badge.plus"
                                    onPress={() => newNote(folder)}
                                >
                                    {t.notes.folder.newNote}
                                </Stack.Toolbar.MenuAction>
                            ) : null}
                            {takesNote ? importFile.action(folder) : null}
                            <Stack.Toolbar.MenuAction
                                icon="folder.badge.plus"
                                onPress={() => newFolder(ours, folder)}
                            >
                                {t.notes.folder.new}
                            </Stack.Toolbar.MenuAction>
                        </Stack.Toolbar.Menu>
                    ) : null}
                </Stack.Toolbar>
            ) : null}
            <NoteList
                rows={rows}
                shown={shown}
                making={importFile.importing ? "note" : making}
                empty={
                    gone ? (
                        <Message
                            icon="folder"
                            title={t.notes.folderGone.title}
                            body={t.notes.folderGone.body}
                        />
                    ) : (
                        <Message icon="doc.text" title={t.notes.empty} />
                    )
                }
            />
        </>
    );
}
