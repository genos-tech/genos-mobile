/**
 * The folder for pictures and files that are not sent yet. The system never empties it, no backup
 * has it, and sign-out deletes it.
 */
import { Directory, File, FileMode, Paths } from "expo-file-system";

import type { OutgoingFolder } from "@shared/outgoing";

import { keepOutOfBackup } from "./transfer";

const root = () => new Directory(Paths.document, "outgoing");
/** What `transfer.ts` puts next to a file while it is sent. */
const FORM = "form";

function place(id: string): Directory {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("not an id");
    return new Directory(root(), id);
}

function fileOf(id: string): File | null {
    const directory = place(id);
    if (!directory.exists) return null;
    const [file] = directory.list().filter((one) => one instanceof File && one.name !== FORM);
    return (file as File | undefined) ?? null;
}

const remove = (directory: Directory) => {
    if (directory.exists) directory.delete();
};

export const outgoingFiles: OutgoingFolder = {
    add(id, from) {
        if (!root().exists) {
            root().create({ intermediates: true });
            keepOutOfBackup(root().uri);
        }
        const directory = place(id);
        directory.create();
        new File(from).moveSync(new File(directory, "file"));
    },
    rename: (id, fileName) => fileOf(id)?.rename(fileName),
    uri: (id) => fileOf(id)?.uri ?? null,
    size: (id) => fileOf(id)?.size ?? 0,
    async head(id, length) {
        const file = fileOf(id)!.open(FileMode.ReadOnly);
        try {
            return await file.readBytes(length);
        } finally {
            file.close();
        }
    },
    ids: () =>
        root().exists
            ? root()
                  .list()
                  .map((one) => one.name)
            : [],
    remove: (id) => remove(place(id)),
};

/** Also what the pickers left behind, had the app been closed in the middle of one. */
export function deleteOutgoingFiles(): void {
    remove(root());
    remove(new Directory(Paths.cache, "ImagePicker"));
    remove(new Directory(Paths.cache, "ImageManipulator"));
}
