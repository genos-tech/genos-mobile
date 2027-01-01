/**
 * The list of every notification case belongs to genos-api. This repository has a copy, and tests
 * its own code against it.
 *
 *   npm run notification-cases                    copies the files of genos-api's main branch
 *   npm run notification-cases -- ../genos-api    copies them from a checkout
 *   npm run notification-cases -- --check         fails when the copy is not that of main (CI)
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const COPY = "__tests__/notification-cases";
const FILES = ["notification_cases.json", "notification_traffic.json"];
const OWNER = "origin/tests/fixtures";
const MAIN = `https://raw.githubusercontent.com/genos-tech/genos-api/main/${OWNER}`;

const download = async (file) => {
    for (let attempt = 1; ; attempt++) {
        const answer = await fetch(`${MAIN}/${file}`).catch((error) => error);
        if (answer.ok) return answer.text();
        if (attempt === 4) {
            throw new Error(`${MAIN}/${file}: ${answer.status ?? answer.message}`);
        }
        await new Promise((done) => setTimeout(done, attempt * 3000));
    }
};

const [from] = process.argv.slice(2);
const isCheck = from === "--check";
const old = [];
for (const file of FILES) {
    const theirs =
        from && !isCheck
            ? await readFile(path.join(from, OWNER, file), "utf8")
            : await download(file);
    const copy = path.join(COPY, file);
    if (!isCheck) {
        await mkdir(COPY, { recursive: true });
        await writeFile(copy, theirs);
    } else if ((await readFile(copy, "utf8").catch(() => "")) !== theirs) old.push(copy);
}
if (old.length > 0) {
    console.error(
        `Not the same as in genos-api: ${old.join(", ")}\n` +
            "Run `npm run notification-cases`, then the tests. A change to the list itself is made in\n" +
            'genos-api first (README.md, "Notifications").'
    );
    process.exit(1);
}
console.log(isCheck ? "The notification cases are those of genos-api." : `Copied to ${COPY}.`);
