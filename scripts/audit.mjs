// Dependency audit: fails on a high or critical advisory that nobody has looked at.
// An accepted one is listed in audit-allow.json with the reason and a date to look again.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const run = spawnSync("npm", ["audit", "--json"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
});
const report = JSON.parse(run.stdout || "{}");
if (!report.vulnerabilities) {
    console.error("npm audit gave no report.");
    console.error(run.stderr || run.stdout);
    process.exit(1);
}

const found = new Map();
for (const entry of Object.values(report.vulnerabilities)) {
    for (const via of entry.via) {
        if (typeof via === "object" && ["high", "critical"].includes(via.severity)) {
            found.set(via.url.split("/").pop(), `${via.severity} ${via.name}: ${via.title}`);
        }
    }
}

const allowed = JSON.parse(readFileSync(new URL("./audit-allow.json", import.meta.url), "utf8"));
const today = new Date().toISOString().slice(0, 10);
for (const { id, package: name, reviewBy } of allowed) {
    if (!found.has(id)) console.log(`::notice::${id} (${name}) is gone: remove it from the list.`);
    else if (reviewBy < today) console.log(`::warning::${id} (${name}) was due for review.`);
}

const known = new Set(allowed.map((a) => a.id));
const open = [...found].filter(([id]) => !known.has(id));
if (open.length) {
    for (const [id, text] of open) console.error(`${id}  ${text}`);
    process.exit(1);
}
console.log(`No unreviewed high or critical advisory (${found.size} accepted).`);
