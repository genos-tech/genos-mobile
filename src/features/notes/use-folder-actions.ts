/** What a person does with note folders, and a new note: asked, done, and said if it did not work. */
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Alert } from "react-native";

import type { RowAction } from "@/components/swipe";
import { useDataState } from "@/features/data/data";
import { openScreen } from "@/features/links/open-address";
import { useMessages } from "@/i18n";
import { askName } from "@/platform/ask-name";
import { choose } from "@/platform/choose";
import { haptics } from "@/platform/haptics";
import { working } from "@/features/working/working";
import { format } from "@shared/format";
import { ApiError } from "@shared/api";
import { contentsOf, type FolderSection, heldBy, problemOf, rightsOf } from "@shared/note-folders";
import type { Folder } from "@shared/notes";

import { useNoteFavorites } from "./use-note-favorites";

export function useFolderActions() {
    const t = useMessages();
    const words = t.notes.folder;
    const state = useDataState();
    const does = state.status === "ready" ? state.data.noteFolders : null;
    const notes = state.status === "ready" ? state.data.notes : null;
    /** What the list says it waits for. */
    const [making, setMaking] = useState<"note" | "folder" | null>(null);
    const favorites = useNoteFavorites();
    const busy = useRef(false);

    /** A failure says why, and the same can be tried again. */
    async function run(work: () => Promise<unknown>) {
        try {
            await work();
        } catch (error) {
            haptics.error();
            Alert.alert(words.problem[problemOf(error)], undefined, [
                { text: words.cancel, style: "cancel" },
                { text: t.error.retry, onPress: () => void run(work) },
            ]);
        }
    }

    function newNote(folder: number | null) {
        if (!does) return;
        haptics.selection();
        void run(async () => {
            // A second tap must not make a second note.
            if (busy.current) return;
            busy.current = true;
            setMaking("note");
            try {
                const id = await does.newNote(t.notes.untitled, folder);
                openScreen({ screen: "note", id, kind: "personal" });
            } finally {
                busy.current = false;
                setMaking(null);
            }
        });
    }

    function newFolder(section: FolderSection, parent: number | null) {
        if (!does) return;
        const title = section === "team" && parent === null ? words.newTeam : words.new;
        askName({
            title,
            save: words.create,
            cancel: words.cancel,
            done: (name) => {
                const create = (visibility: "public" | "private" | null) =>
                    void run(() =>
                        working("creating", () => does.create(section, name, parent, visibility))
                    );
                // Only a team folder at the top has nothing to take its access from.
                if (section !== "team" || parent !== null) return create(null);
                choose(
                    format(words.who, { name }),
                    [
                        { title: words.everyone, run: () => create("public") },
                        { title: words.private, run: () => create("private") },
                    ],
                    words.cancel
                );
            },
        });
    }

    function rename(folder: Folder) {
        askName({
            title: words.rename,
            value: folder.name,
            save: words.save,
            cancel: words.cancel,
            done: (name) =>
                void run(() => working("saving", async () => does?.rename(folder, name))),
        });
    }

    /**
     * The folder and what goes with it, as the server has them now: the device's copy may lack what
     * was added elsewhere, and the server deletes that too. Null when the folder is gone.
     */
    async function readFolder(id: number) {
        if (busy.current) return undefined;
        busy.current = true;
        setMaking("folder");
        try {
            const lists = await notes?.anew();
            if (!lists) throw new ApiError("offline");
            const folder = lists.folders.find((one) => one.id === id);
            if (!folder) return null;
            return { folder, held: heldBy(lists, folder), inside: contentsOf(lists, folder) };
        } finally {
            busy.current = false;
            setMaking(null);
        }
    }

    type Told = NonNullable<Awaited<ReturnType<typeof readFolder>>>;

    function ask(told: Told, then?: () => void) {
        const { folder, inside } = told;
        const body =
            inside.notes || inside.folders
                ? format(words.deleteWith, { notes: inside.notes, folders: inside.folders })
                : words.deleteEmpty;
        Alert.alert(format(words.deleteTitle, { name: folder.name }), body, [
            { text: words.cancel, style: "cancel" },
            {
                text: words.delete,
                style: "destructive",
                onPress: () =>
                    void run(async () => {
                        // The question may have stood for a while.
                        const now = await working("deleting", () => readFolder(folder.id));
                        if (now === undefined) return;
                        if (now === null) return then?.();
                        const before = new Set(told.held);
                        if (now.held.some((one) => !before.has(one))) return ask(now, then);
                        await working("deleting", async () => does?.remove(now.folder));
                        haptics.success();
                        then?.();
                    }),
            },
        ]);
    }

    function remove({ id }: Folder, then?: () => void) {
        haptics.selection();
        void run(async () => {
            const told = await readFolder(id);
            if (told === null) then?.();
            else if (told) ask(told, then);
        });
    }

    /** What can be done with a folder, as its menus offer it. */
    function actionsFor(folder: Folder, removed?: () => void): RowAction[] {
        if (!does) return [];
        const rights = rightsOf(folder);
        return [
            favorites.action({ kind: "folder", id: String(folder.id) }),
            ...(rights.rename
                ? [
                      {
                          key: "rename",
                          title: words.rename,
                          icon: "pencil" as const,
                          color: "accentText" as const,
                          run: () => rename(folder),
                      },
                  ]
                : []),
            ...(rights.move
                ? [
                      {
                          key: "move",
                          title: words.move,
                          icon: "folder" as const,
                          color: "textSecondary" as const,
                          run: () => router.push(`/move-folder?id=${folder.id}`),
                      },
                  ]
                : []),
            // Without a connection nobody knows what would go with it.
            ...(rights.remove && !notes?.isOffline()
                ? [
                      {
                          key: "delete",
                          title: words.delete,
                          icon: "trash" as const,
                          color: "textSecondary" as const,
                          destructive: true,
                          run: () => remove(folder, removed),
                      },
                  ]
                : []),
        ];
    }

    return { can: !!does, making, newNote, newFolder, actionsFor, does };
}
