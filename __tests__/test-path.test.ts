/** The simulator check opens only the screens on the app's list: one that is missing is never seen. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

test("the sheet the check pictures for a new milestone is on the list", () => {
    const [, path] = /new_milestone=\([^)]*?-genosTestPath "([^"]+)"/.exec(
        read("scripts/simulator-check.sh")
    )!;
    expect(read("src/features/navigation/test-path.ts")).toContain(`"${path}"`);
});
