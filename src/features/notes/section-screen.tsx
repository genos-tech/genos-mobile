/** One section of the notes, or one folder in it. */
import { router, Stack, useLocalSearchParams } from "expo-router";
import type { SymbolViewProps } from "expo-symbols";
import { useEffect, useMemo } from "react";

import { Message, MessageView } from "@/components/message-view";
import { placeOf } from "@/components/rows";
import { firstFew, useShowAll } from "@/components/show-more-row";
import { type Messages, useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { rightsOf } from "@shared/note-folders";
import { format } from "@shared/format";
import {
    isSection,
    milestoneNotes,
    noteChats,
    notesOfChat,
    projectNotes,
    type Section,
    shelfOf,
    taskProjects,
} from "@shared/notes";

import { useImportFile } from "./import-file";
import { type ListRow, NoteList, noteRows } from "./note-list";
import { useFolderActions } from "./use-folder-actions";
import { useNotes } from "./use-notes";
import { useNotesPlace, type Within } from "./use-notes-place";

/** The key of the choice to see closed milestones. */
const CLOSED = "notes:closed";
const CHAT_ICONS: Record<string, SymbolViewProps["name"]> = {
    dm: "person",
    gm: "person.2",
    mdm: "person.2",
    pm: "folder",
};

const projectName = (id: number, name: string, t: Messages) =>
    name || format(t.notes.project, { id });

const idOf = (param?: string) => (param && /^\d+$/.test(param) ? Number(param) : undefined);

export function SectionScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const { section, folder, project, milestone, chat, kept } = useLocalSearchParams<{
        section: string;
        folder?: string;
        project?: string;
        milestone?: string;
        chat?: string;
        kept?: string;
    }>();
    if (isSection(section)) {
        return (
            <Shelf
                section={section}
                folder={idOf(folder) ?? null}
                project={section === "task" ? idOf(project) : undefined}
                milestone={section === "task" ? idOf(milestone) : undefined}
                chat={section === "chat" ? chat : undefined}
                kept={kept === "1"}
                onReady={onReady}
            />
        );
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
    project,
    milestone,
    chat,
    kept,
    onReady,
}: {
    section: Section;
    folder: number | null;
    project?: number;
    milestone?: number;
    chat?: string;
    /** Opened because it was open when the app was left. */
    kept: boolean;
    onReady?: () => void;
}) {
    const t = useMessages();
    const shown = useNotes();
    const { value, status } = shown.page;
    const ready = status === "ready";
    const { isOpen, toggle } = useShowAll();
    const here = value?.folders.find((one) => one.id === folder && one.section === section);
    const inProject = value?.projects?.find((one) => one.id === project);
    const inMilestone = value?.milestones?.find((one) => one.id === milestone);
    // The name of its notes.
    const inChat =
        chat === undefined
            ? undefined
            : value?.notes.find((note) => note.section === "chat" && note.link?.chatId === chat);
    // Something that was deleted meanwhile, not one that is only not loaded yet.
    const gone =
        ready &&
        ((folder !== null && !here) ||
            (project !== undefined && !inProject) ||
            (milestone !== undefined && !inMilestone) ||
            (chat !== undefined && !inChat));
    useNotesPlace(section, { folder: folder ?? undefined, project, milestone, chat }, gone, kept);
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

    // One choice for the whole of Task Notes, as on the web.
    const showClosed = isOpen(CLOSED);
    const title =
        here?.name ??
        inMilestone?.title ??
        (inProject && projectName(inProject.id, inProject.name, t)) ??
        inChat?.place ??
        t.notes.sections[section];
    const moreKey = `notes:${section}:${project ?? folder ?? "top"}`;
    const allShown = isOpen(moreKey);

    const listed = useMemo((): ListRow[] => {
        if (!value || gone) return [];
        /** Folders or milestones: only the first few when notes follow them. */
        const few = (
            list: string,
            places: ListRow[],
            follows: boolean,
            /** Closing goes back to it: the heading, or else the first row. */
            heading = places[0]?.key ?? ""
        ) => {
            const { shown: some, more } = follows
                ? firstFew(places, allShown)
                : { shown: places, more: false };
            const count = some.length + (more ? 1 : 0);
            const rows = some.map((row, index) => ({ ...row, ...placeOf(index, count) }));
            if (!more) return rows;
            return [
                ...rows,
                {
                    key: `more:${moreKey}`,
                    more: heading,
                    list,
                    open: allShown,
                    count: places.length,
                    onToggle: () => toggle(moreKey),
                    ...placeOf(count - 1, count),
                },
            ];
        };
        const closedRow = (closed: number): ListRow[] =>
            closed
                ? [
                      {
                          key: "closed",
                          closedCount: closed,
                          shown: showClosed,
                          onToggle: () => toggle(CLOSED),
                      },
                  ]
                : [];
        const placeRow = (
            key: string,
            icon: SymbolViewProps["name"],
            name: string,
            count: number,
            within: Within
        ) => ({ key, icon, name, count, section, within, first: false, last: false });

        // A copy that an older app kept names no projects: the notes are one list, as then.
        if (section === "task" && value.projects) {
            if (project === undefined) {
                const { projects, notes, closed } = taskProjects(value, showClosed);
                return [
                    ...projects.map((one, index) => ({
                        ...placeRow(`project:${one.id}`, "folder", "", one.count, {
                            project: one.id,
                        }),
                        name: projectName(one.id, one.name, t),
                        ...placeOf(index, projects.length),
                    })),
                    ...closedRow(closed),
                    ...noteRows(notes, (note) => note.place),
                ];
            }
            if (milestone === undefined) {
                const found = projectNotes(value, project, showClosed);
                const milestones = few(
                    t.notes.milestones,
                    found.milestones.map((one) => ({
                        ...placeRow(
                            `milestone:${one.id}`,
                            one.closed ? "flag.checkered" : "flag",
                            one.name || t.notes.untitled,
                            one.count,
                            { project, milestone: one.id }
                        ),
                        closed: one.closed,
                    })),
                    found.notes.length > 0,
                    "milestones"
                );
                const headed = milestones.length > 0 || found.closed > 0;
                return [
                    ...(headed ? [{ key: "milestones", heading: t.notes.milestones }] : []),
                    ...milestones,
                    ...closedRow(found.closed),
                    ...(headed && found.notes.length
                        ? [{ key: "notes", heading: t.notes.noMilestone }]
                        : []),
                    ...noteRows(found.notes, (note) => note.place),
                ];
            }
            return noteRows(milestoneNotes(value, project, milestone), (note) => note.place);
        }
        if (section === "chat") {
            if (chat !== undefined) return noteRows(notesOfChat(value, chat), () => "");
            const chats = noteChats(value);
            return chats.map((one, index) => ({
                ...placeRow(
                    `chat:${one.id}`,
                    CHAT_ICONS[one.kind] ?? "bubble.left",
                    one.name || t.notes.untitled,
                    one.count,
                    { chat: one.id }
                ),
                ...placeOf(index, chats.length),
            }));
        }
        const shelf = shelfOf(value, section, folder);
        const named = section !== "mine" && section !== "team";
        return [
            ...few(
                value.folders.find((one) => one.id === folder)?.name ?? t.notes.sections[section],
                shelf.folders.map((one) => ({
                    ...placeRow(`folder:${one.id}`, "folder", one.name, one.count, {
                        folder: one.id,
                    }),
                    within: undefined,
                    folder: one.id,
                })),
                shelf.notes.length > 0
            ),
            ...(shelf.folders.length && shelf.notes.length
                ? [{ key: "notes", heading: t.tabs.notes }]
                : []),
            // In a folder, every note would say the name of that folder.
            ...noteRows(shelf.notes, (note) => (named ? note.place : "")),
        ];
    }, [
        value,
        gone,
        section,
        folder,
        project,
        milestone,
        chat,
        t,
        showClosed,
        allShown,
        moreKey,
        toggle,
    ]);
    // Made at every draw, so that a menu says what is starred now.
    const rows = listed.map((row): ListRow => {
        if (!("folder" in row) || !value) return row;
        const one = value.folders.find((known) => known.id === row.folder);
        return one ? { ...row, actions: actionsFor(one) } : row;
    });

    return (
        <>
            <Stack.Screen options={{ title: gone && folder === null ? "" : title }} />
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
                    gone && folder !== null ? (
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
