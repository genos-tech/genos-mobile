// Writes the Japanese words the phone's emoji search knows, from Unicode's own annotations.
//
// Run it when `@emoji-mart/data` or the annotations change. Unpack the two npm packages
// `cldr-annotations-full` and `cldr-annotations-derived-full` (the version below), then:
//   node scripts/emoji-japanese.mjs <cldr-annotations-full> <cldr-annotations-derived-full>
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const VERSION = "49.1.0";
const [full, derived] = process.argv.slice(2);
if (!full || !derived) throw new Error("Give the folders of the two unpacked packages.");

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
for (const folder of [full, derived]) {
    const { version } = read(join(folder, "package.json"));
    if (version !== VERSION) throw new Error(`${folder} is ${version}, not ${VERSION}.`);
}

/** CLDR leaves out the mark that asks for the picture form. */
const plain = (emoji) => emoji.replaceAll("\uFE0F", "");

const words = new Map();
for (const annotations of [
    read(join(full, "annotations/ja/annotations.json")).annotations.annotations,
    read(join(derived, "annotationsDerived/ja/annotations.json")).annotationsDerived.annotations,
]) {
    for (const [emoji, { default: keywords = [], tts = [] }] of Object.entries(annotations))
        words.set(plain(emoji), [...new Set([...tts, ...keywords])]);
}

const list = createRequire(import.meta.url)("@emoji-mart/data");
const out = {};
let without = 0;
for (const one of Object.values(list.emojis)) {
    const key = plain(one.skins[0].native);
    const found = words.get(key);
    if (found?.length) out[key] = found.join("|");
    else without += 1;
}

const to = new URL("../src/features/emoji/japanese.json", import.meta.url);
writeFileSync(to, `${JSON.stringify(out, null, 4)}\n`);
console.log(`${Object.keys(out).length} emoji with words, ${without} without.`);
