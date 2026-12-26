/**
 * The folder for pictures and files that are not sent yet, one for each team: what no message of
 * its own database has is taken out of it. The system never empties it, no backup has it, and
 * sign-out deletes it.
 */
import { Directory, File, FileMode, Paths } from "expo-file-system";

import type { OutgoingFolder } from "@shared/outgoing";

import type { TeamPlace } from "./team-place";
import { keepOutOfBackup } from "./transfer";

const home = () => new Directory(Paths.document, "outgoing");
const others = () => new Directory(Paths.document, "outgoing-teams");
const rootOf = (team: TeamPlace) => (team === null ? home() : new Directory(others(), team));
/** What `transfer.ts` puts next to a file while it is sent. */
const FORM = "form";

const remove = (directory: Directory) => {
    if (directory.exists) directory.delete();
};

export function outgoingFiles(team: TeamPlace): OutgoingFolder {
    const root = () => rootOf(team);

    function place(id: string): Directory {
        if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("not an id");
        return new Directory(root(), id);
    }

    function fileOf(id: string): File | null {
        const directory = place(id);
        if (!directory.exists) return null;
        const files = directory.list().filter((one): one is File => one instanceof File);
        // The form of a file for a task has the file's name before it.
        const forms = [FORM, ...files.map(({ name }) => `${name}.${FORM}`)];
        return files.find(({ name }) => !forms.includes(name)) ?? null;
    }

    return {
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
}

/** Of one team. */
export const deleteOutgoingOf = (team: TeamPlace) => remove(rootOf(team));

/** Of every team. */
export function deleteOutgoingFiles(): void {
    try {
        remove(home());
    } finally {
        remove(others());
    }
}
