/**
 * The folder for the pictures and files of messages. The system may empty it when the device is
 * full, never backs it up, and sign-out deletes it. A place in it is named after a key of our own,
 * never after anything another person wrote.
 */
import { Directory, File, FileMode, Paths } from "expo-file-system";

import type { FileFolder } from "@shared/files";

const root = () => new Directory(Paths.cache, "message-files");
const PART = "part";

function place(key: string): Directory {
    if (!/^[0-9a-f]{64}$/.test(key)) throw new Error("not a key");
    return new Directory(root(), key);
}

const remove = (directory: Directory) => {
    if (directory.exists) directory.delete();
};

export const messageFiles: FileFolder = {
    find(key) {
        const directory = place(key);
        if (!directory.exists) return null;
        return directory.list().find((file) => file.name !== PART)?.uri ?? null;
    },

    begin(key) {
        const directory = place(key);
        remove(directory);
        directory.create({ intermediates: true });
        return new File(directory, PART).uri;
    },

    finish(key, fileName) {
        const file = new File(place(key), PART);
        file.rename(fileName);
        return new File(place(key), fileName).uri;
    },

    remove: (key) => remove(place(key)),

    copy: (from, to) => new File(from).copySync(new File(to)),

    clear: () => remove(root()),

    trim(most) {
        if (!root().exists) return;
        const kept = root()
            .list()
            .filter((one) => one instanceof Directory)
            .map((directory) => ({ directory, ...directory.info() }))
            .sort((a, b) => (b.creationTime ?? 0) - (a.creationTime ?? 0));
        let total = 0;
        for (const { directory, size } of kept) {
            total += size ?? 0;
            if (total > most) directory.delete();
        }
    },

    has: (uri) => new File(uri).exists,

    size: (uri) => new File(uri).size ?? 0,

    async head(uri, length) {
        const file = new File(uri).open(FileMode.ReadOnly);
        try {
            return await file.readBytes(length);
        } finally {
            file.close();
        }
    },
};
