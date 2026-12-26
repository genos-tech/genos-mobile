/** The tab: where the notes are, and the ones opened last. */
import { UndoBar } from "@/components/undo";
import type { SymbolViewProps } from "expo-symbols";
import { useEffect, useMemo } from "react";

import { Message } from "@/components/message-view";
import { placeOf } from "@/components/rows";
import { TabToolbar } from "@/features/navigation/tab-root";
import { useMessages } from "@/i18n";
import { icons } from "@/theme";
import { type NoteRow, type Section, SECTIONS } from "@shared/notes";

import { type ListRow, NoteList, noteRows } from "./note-list";
import { useNotes } from "./use-notes";
import { useNotesStart } from "./use-notes-place";

const ICONS: Record<Section, SymbolViewProps["name"]> = {
    mine: "person",
    team: "person.2",
    task: icons.task,
    shared: "person.crop.circle.badge.checkmark",
    chat: "bubble.left",
};
/** These have a row also when there is nothing in them. */
const ALWAYS: readonly Section[] = ["mine", "team", "task"];
/** A screen or two of them. The rest is in its section, and the search finds it. */
const RECENT = 20;

export function NotesScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const shown = useNotes();
    const { value, status } = shown.page;
    const ready = status === "ready";
    useNotesStart();

    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const rows = useMemo((): ListRow[] => {
        if (!value) return [];
        const where = (note: NoteRow) => note.place || t.notes.sections[note.section];
        const counted = SECTIONS.map((section) => ({
            section,
            count: value.notes.filter((note) => note.section === section).length,
        })).filter(({ section, count }) => count || ALWAYS.includes(section));
        const recent = value.recent.slice(0, RECENT);
        return [
            ...counted.map(({ section, count }, index) => ({
                key: `section:${section}`,
                icon: ICONS[section],
                name: t.notes.sections[section],
                count,
                section,
                ...placeOf(index, counted.length),
            })),
            ...(recent.length ? [{ key: "recent", heading: t.notes.recent }] : []),
            ...noteRows(recent, where),
        ];
    }, [value, t]);

    return (
        <>
            <TabToolbar search="notes" />
            <NoteList
                rows={rows}
                shown={shown}
                // The rows of the sections are there also with nothing in them.
                empty={<Message title={t.notes.empty} />}
            />
            <UndoBar />
        </>
    );
}
