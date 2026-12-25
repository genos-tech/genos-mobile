// Whether the parts of the simulator check took every picture of the list between them.
// Each part leaves `<any name>.txt` with a line for each check: PASS, FAIL, SKIP, or OTHER if it
// was left to another part. A check needs a PASS, no FAIL, and its picture in a folder beside it.
// Usage: node gather-pictures.mjs <folder with the .txt files> <folder with the pictures>
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const [lists, pictures] = process.argv.slice(2);
const verdicts = new Map();
for (const file of readdirSync(lists).filter((name) => name.endsWith(".txt"))) {
    for (const line of readFileSync(join(lists, file), "utf8").split("\n").filter(Boolean)) {
        const [verdict, name] = line.split(" ");
        if (!verdicts.has(name)) verdicts.set(name, new Set());
        verdicts.get(name).add(verdict);
    }
}

const wrong = [];
for (const [name, seen] of verdicts) {
    if (seen.has("FAIL")) wrong.push(`FAIL ${name}`);
    else if (seen.has("SKIP")) wrong.push(`SKIP ${name}: six screens of its part failed already.`);
    else if (!seen.has("PASS")) wrong.push(`FAIL ${name}: no part took it.`);
    else if (!existsSync(join(pictures, `${name}.png`)))
        wrong.push(`FAIL ${name}: its picture is not there.`);
}
wrong.forEach((line) => console.log(line));
console.log(`${verdicts.size - wrong.length} of ${verdicts.size} screens passed.`);
if (wrong.length || !verdicts.size) process.exitCode = 1;
