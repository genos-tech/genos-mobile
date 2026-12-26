/**
 * The notification extension is built from a list of files, the app from all of them. A file the
 * list lacks breaks only a build with notifications, which no check before a release makes.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

test("the extension is built with every part the app's notification code has", () => {
    const plugin = readFileSync(join(root, "plugins/with-push.js"), "utf8");
    const parts = readdirSync(join(root, "modules/genos-push/ios"))
        // The app's own door to them, which needs Expo.
        .filter((name) => name.endsWith(".swift") && name !== "GenosPushModule.swift");
    expect(parts.filter((name) => !plugin.includes(`"ios/${name}"`))).toEqual([]);
});
