import fs from "node:fs";
import path from "node:path";

import { ANDROID_SYMBOLS } from "@/theme/android-symbols";

const root = path.join(__dirname, "..");
const material: Record<string, number> = JSON.parse(
    fs.readFileSync(path.join(root, "node_modules/expo-symbols/src/android/symbols.json"), "utf8")
);
// Every name Apple has, as the type of the library lists them.
const apple = new Set(
    fs
        .readFileSync(
            path.join(root, "node_modules/sf-symbols-typescript/dist/index.d.ts"),
            "utf8"
        )
        .match(/'[a-z0-9.]+'/g)
        ?.map((quoted) => quoted.slice(1, -1))
);
const sources = (folder: string): string[] =>
    fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
        const at = path.join(folder, entry.name);
        if (entry.isDirectory()) return sources(at);
        return /\.tsx?$/.test(entry.name) ? [at] : [];
    });

// A name without a dot is a word like any other, so only the dotted ones can be told apart.
test("every symbol a screen names has one on Android", () => {
    const named = sources(path.join(root, "src")).flatMap(
        (file) => fs.readFileSync(file, "utf8").match(/"[a-z0-9]+(\.[a-z0-9]+)+"/g) ?? []
    );
    const missing = named
        .map((quoted) => quoted.slice(1, -1))
        .filter((name) => apple.has(name) && !ANDROID_SYMBOLS[name]);
    expect([...new Set(missing)]).toEqual([]);
});

test("every Android symbol exists", () => {
    expect(Object.values(ANDROID_SYMBOLS).filter((name) => !material[name])).toEqual([]);
});
