/**
 * The folder for the small pictures of the built-in emoji. They are the same for everyone and say
 * nothing about a person, so sign-out leaves them, and the limit of the message files does not
 * count them. The system may empty it when the device is full, and never backs it up.
 */
import { Directory, File, Paths } from "expo-file-system";

import type { PictureFolder } from "@shared/emoji-pictures";

const root = () => new Directory(Paths.cache, "emoji-pictures");
const index = () => new File(root(), "index.json");
const coming = () => new File(root(), "coming.json");

export const emojiFolder: PictureFolder = {
    async index() {
        const file = index();
        return file.exists ? file.text() : null;
    },

    uri: (version, name) => new File(root(), version, name).uri,

    has: (uri) => new File(uri).exists,

    begin() {
        root().create({ intermediates: true, idempotent: true });
        return coming().uri;
    },

    read: (uri) => new File(uri).text(),

    start(version) {
        const directory = new Directory(root(), version);
        if (directory.exists) directory.delete();
        directory.create({ intermediates: true });
    },

    write: (version, name, base64) =>
        new File(root(), version, name).writeSync(base64, { encoding: "base64" }),

    keep(version, text) {
        index().writeSync(text);
        for (const one of root().list()) {
            if (one.name !== version && one.name !== "index.json") one.delete();
        }
    },
};
