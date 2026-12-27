/**
 * The notification extension is built from a list of files, the app from all of them. A file the
 * list lacks breaks only a build with notifications, which no check before a release makes.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

/**
 * The app's own doors to them, which need Expo, an answer that is typed in a notification, and calls:
 * iOS gives those to the app itself.
 */
const ONLY_THE_APP = [
    "GenosPushModule.swift",
    "PushReplyHost.swift",
    "PushReplies.swift",
    "GenosRingModule.swift",
    "RingHost.swift",
    "RingWords.swift",
];

test("the extension is built with every part the app's notification code has", () => {
    const plugin = readFileSync(join(root, "plugins/with-push.js"), "utf8");
    const parts = readdirSync(join(root, "modules/genos-push/ios")).filter(
        (name) => name.endsWith(".swift") && !ONLY_THE_APP.includes(name)
    );
    expect(parts.filter((name) => !plugin.includes(`"ios/${name}"`))).toEqual([]);
});
