/** The tab: the notes opened last, the starred ones, and where the rest are. */
import { type Href, Stack } from "expo-router";
import type { SymbolViewProps } from "expo-symbols";
import { useEffect, useMemo } from "react";
import { View } from "react-native";

import { Button } from "@/components/button";
import { Message } from "@/components/message-view";
import { placeOf } from "@/components/rows";
import { firstFew } from "@/components/show-more-row";
import { UndoBar } from "@/components/undo";
import { useChoice } from "@/features/choices/choices";
import { TabToolbar } from "@/features/navigation/tab-root";
import { useMessages } from "@/i18n";
import { icons, spacing } from "@/theme";
import { TeamName } from "@/features/teams/team-name";
import { useTeams } from "@/features/teams/use-teams";
import { contentsOf } from "@shared/note-folders";
import { keyOf, type NoteRow, type Section, SECTIONS } from "@shared/notes";

import { type ListRow, NoteList, noteRows } from "./note-list";
import { useFolderActions } from "./use-folder-actions";
import { useImportFile } from "./import-file";
import { useNoteFavorites } from "./use-note-favorites";
import { useNotes } from "./use-notes";
import { useNotesStart } from "./use-notes-place";

const ICONS: Record<Section, SymbolViewProps["name"]> = {
    mine: "person",
    team: "person.2",
    task: icons.task,
    shared: "person.crop.circle.badge.checkmark",
    chat: "bubble.left",
};
/** A screen or two of them. The rest is in its section, and the search finds it. */
const RECENT = 20;
export function NotesScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    // The team's decisions are for its members: a guest of it is not given them.
    const guest = !!useTeams().open?.guest;
    const shown = useNotes();
    const { value, status } = shown.page;
    const ready = status === "ready";
    useNotesStart();
    const { can, making, newNote, newFolder, actionsFor } = useFolderActions();
    const importFile = useImportFile();
    const starred = useNoteFavorites().list;
    const [all, setAll] = useChoice("notesAll");

    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const listed = useMemo((): ListRow[] => {
        if (!value) return [];
        const where = (note: NoteRow) => note.place || t.notes.sections[note.section];
        const counted = SECTIONS.map((section) => ({
            section,
            count: value.notes.filter((note) => note.section === section).length,
            // A folder with nothing in it keeps its section: it is reached through it.
        })).filter(
            ({ section, count }) => count || value.folders.some((one) => one.section === section)
        );
        // The starred folders first, then the notes, as they are now: a name can have changed.
        const folders = starred.flatMap((found) => {
            if (found.kind !== "folder") return [];
            return value.folders.filter((one) => String(one.id) === found.id);
        });
        const notes = starred.flatMap((found): NoteRow[] => {
            if (found.kind !== "note") return [];
            const known = value.notes.find(
                (note) => note.id === found.id && note.kind === found.noteKind
            );
            return known ? [known] : [];
        });
        // A starred note stands under "Favorites" and not a second time.
        const listedThere = new Set(notes.map(keyOf));
        const recent = value.recent
            .filter((note) => !listedThere.has(keyOf(note)))
            .slice(0, RECENT);
        /** A heading, the first rows of its list, and the way to the rest. */
        const list = (
            key: keyof typeof all,
            heading: string,
            found: readonly ListRow[]
        ): ListRow[] => {
            if (!found.length) return [];
            const open = all[key];
            const { shown: shownRows, more } = firstFew(found, open);
            const count = shownRows.length + (more ? 1 : 0);
            return [
                { key, heading },
                ...shownRows.map((row, index) => ({ ...row, ...placeOf(index, count) })),
                ...(more
                    ? [
                          {
                              key: `more:${key}`,
                              more: key,
                              list: heading,
                              open,
                              count: found.length,
                              onToggle: () => setAll((now) => ({ ...now, [key]: !now[key] })),
                              ...placeOf(count - 1, count),
                          },
                      ]
                    : []),
            ];
        };
        const favorites: ListRow[] = [
            ...folders.map((one) => ({
                key: `favorite:folder:${one.id}`,
                icon: "folder" as const,
                name: one.name,
                count: contentsOf(value, one).notes,
                section: one.section,
                folder: one.id,
            })),
            ...noteRows(notes, where).map((row) => ({ ...row, key: `favorite:${row.key}` })),
        ].map((row, index, every) => ({ ...row, ...placeOf(index, every.length) }));
        return [
            ...list("recent", t.notes.recent, noteRows(recent, where)),
            ...list("favorites", t.find.headings.favorites, favorites),
            ...(counted.length
                ? [
                      { key: "browse", heading: t.notes.browse },
                      // "What did we decide?" without knowing how a project is filed.
                      ...(guest
                          ? []
                          : [
                                {
                                    key: "decisions",
                                    link: {
                                        icon: "checkmark.seal" as const,
                                        name: t.notes.decisions.title,
                                        to: "/notes/decisions" as Href,
                                    },
                                    ...placeOf(0, counted.length + 1),
                                },
                            ]),
                  ]
                : []),
            ...counted.map(({ section, count }, index) => ({
                key: `section:${section}`,
                icon: ICONS[section],
                name: t.notes.sections[section],
                count,
                section,
                ...placeOf(index + (guest ? 0 : 1), counted.length + (guest ? 0 : 1)),
            })),
        ];
    }, [value, t, starred, all, setAll, guest]);
    // Made at every draw, so that a menu says what is starred now.
    const rows = listed.map((row): ListRow => {
        if (!("folder" in row) || !value) return row;
        const one = value.folders.find((known) => known.id === row.folder);
        return one ? { ...row, actions: actionsFor(one) } : row;
    });

    // With no note at all: what to do about it, under the folders if there are any.
    const none =
        value && ready && !value.notes.length ? (
            <View style={{ paddingTop: spacing.xl }}>
                <Message icon="doc.text" title={t.notes.none.title} body={t.notes.none.body}>
                    {can ? (
                        <Button
                            variant="primary"
                            title={t.notes.folder.newNote}
                            busy={making === "note"}
                            onPress={() => newNote(null)}
                            style={{ marginTop: spacing.sm }}
                        />
                    ) : null}
                </Message>
            </View>
        ) : undefined;

    return (
        <>
            <TabToolbar
                search="notes"
                menu={
                    can ? (
                        <Stack.Toolbar.Menu icon="plus" accessibilityLabel={t.notes.folder.add}>
                            <Stack.Toolbar.MenuAction
                                icon="doc.badge.plus"
                                onPress={() => newNote(null)}
                            >
                                {t.notes.folder.newNote}
                            </Stack.Toolbar.MenuAction>
                            {importFile.action(null)}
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
            <NoteList
                rows={rows}
                shown={shown}
                making={importFile.importing ? "note" : making}
                empty={none ?? <Message title={t.notes.empty} />}
                footer={rows.length ? none : undefined}
                header={<TeamName />}
            />
            <UndoBar />
        </>
    );
}
