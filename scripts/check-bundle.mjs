// Proves that a bundle built without the simulator check has none of its invented
// answers, chats, files, groups, inbox, notes, tasks and teams.
// Usage: check-bundle.mjs [folder], after `npm run bundle:ios`.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const folder = process.argv[2] ?? "dist";
const bundles = readdirSync(folder, { recursive: true })
    .filter((file) => /\.(hbc|js)$/.test(file))
    .map((file) => readFileSync(join(folder, file)));

const has = (text) => bundles.some((bundle) => bundle.includes(text));
// A text that is always there: otherwise this search would find nothing in any bundle.
if (!has("Quick capture")) {
    console.error(`Bundle check failed: no readable bundle in ${folder}.`);
    process.exit(1);
}
if (
    [
        "Translate the kiosk screens",
        "test-ask-",
        "test-chat-",
        "test-draft-",
        "test-event-",
        "test-group-",
        "test-huddle-",
        "test-inbox-",
        "test-note-",
        "test-safety-",
        "test-task-",
        "test-team-",
        "test-tidy-",
    ].some(has)
) {
    console.error(
        "Bundle check failed: the invented answers, chats, files, groups, huddles, inbox, notes, tasks or teams are in the bundle."
    );
    process.exit(1);
}
console.log(
    "Bundle check passed: no invented answers, chats, files, groups, huddles, inbox, notes, tasks or teams."
);
