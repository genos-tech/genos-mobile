/** The tab: where the notes are, the ones opened last, and a search in all of them. */
import { Stack } from "expo-router";
import type { SymbolViewProps } from "expo-symbols";
import { useEffect, useMemo, useState } from "react";

import { Message } from "@/components/message-view";
import { placeOf } from "@/components/rows";
import { TabToolbar } from "@/features/navigation/tab-root";
import { useMessages } from "@/i18n";
import { icons } from "@/theme";
import { findNotes, type NoteRow, type Section, SECTIONS } from "@shared/notes";

import { type ListRow, NoteList, noteRows } from "./note-list";
import { useFolderActions } from "./use-folder-actions";
import { useNotes } from "./use-notes";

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
    const [typed, setTyped] = useState("");
    const query = typed.trim();
    const ready = status === "ready";
    const { can, making, newNote, newFolder } = useFolderActions();

    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const rows = useMemo((): ListRow[] => {
        if (!value) return [];
        const where = (note: NoteRow) => note.place || t.notes.sections[note.section];
        if (query) return noteRows(findNotes(value, query), where);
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
    }, [value, query, t]);

    return (
        <>
            <TabToolbar
                menu={
                    can ? (
                        <Stack.Toolbar.Menu icon="plus" accessibilityLabel={t.notes.folder.add}>
                            <Stack.Toolbar.MenuAction
                                icon="doc.badge.plus"
                                onPress={() => newNote(null)}
                            >
                                {t.notes.folder.newNote}
                            </Stack.Toolbar.MenuAction>
                            <Stack.Toolbar.MenuAction
                                icon="folder.badge.plus"
                                onPress={() => newFolder("mine", null)}
                            >
                                {t.notes.folder.new}
                            </Stack.Toolbar.MenuAction>
                            <Stack.Toolbar.MenuAction
                                icon="person.2"
                                onPress={() => newFolder("team", null)}
                            >
                                {t.notes.folder.newTeam}
                            </Stack.Toolbar.MenuAction>
                        </Stack.Toolbar.Menu>
                    ) : null
                }
            />
            <Stack.SearchBar
                placeholder={t.notes.search}
                placement="integratedButton"
                autoCapitalize="none"
                onChangeText={(event) => setTyped(event.nativeEvent.text)}
                onCancelButtonPress={() => setTyped("")}
            />
            <NoteList
                rows={rows}
                shown={shown}
                making={making}
                empty={<Message icon="magnifyingglass" title={t.notes.noneFound} />}
            />
        </>
    );
}
