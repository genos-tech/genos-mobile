/** One section of the notes, or one folder in it. */
import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo } from "react";

import { Message, MessageView } from "@/components/message-view";
import { placeOf } from "@/components/rows";
import { useMessages } from "@/i18n";
import { isSection, type Section, shelfOf } from "@shared/notes";

import { type ListRow, NoteList, noteRows } from "./note-list";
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

    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const rows = useMemo((): ListRow[] => {
        if (!value || gone) return [];
        const shelf = shelfOf(value, section, folder);
        const named = section !== "mine" && section !== "team";
        return [
            ...shelf.folders.map(({ id, name, count }, index) => ({
                key: `folder:${id}`,
                icon: "folder" as const,
                name,
                count,
                section,
                folder: id,
                ...placeOf(index, shelf.folders.length),
            })),
            ...(shelf.folders.length && shelf.notes.length
                ? [{ key: "notes", heading: t.tabs.notes }]
                : []),
            // In a folder, every note would say the name of that folder.
            ...noteRows(shelf.notes, (note) => (named ? note.place : "")),
        ];
    }, [value, gone, section, folder, t]);

    return (
        <>
            <Stack.Screen options={{ title: here?.name ?? t.notes.sections[section] }} />
            <NoteList
                rows={rows}
                shown={shown}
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
