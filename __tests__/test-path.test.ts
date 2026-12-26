/** The simulator check opens only the screens on the app's list: one that is missing is never seen. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

/** These are reached before anyone is signed in to a team, or open a file. */
const ELSEWHERE =
    /^\/(sign-in|two-step|apple-account|no-team|welcome|choose-team|update$|open-(picture|file)$)/;

test("every screen the check asks for can be opened", () => {
    const list = read("src/features/navigation/test-path.ts");
    const asked = [
        ...read("scripts/simulator-check.sh").matchAll(/-genosTestPath (?:"([^"]+)"|([^\s")]+))/g),
    ].flatMap(([, quoted, plain]) => {
        const path = (quoted ?? plain)!;
        // The comments of a task, one's own and another's: `for one in own:2 theirs:1`.
        return path.includes("${one#*:}")
            ? ["1", "2"].map((id) => path.replace("${one#*:}", id))
            : [path];
    });
    expect(asked.length).toBeGreaterThan(50);
    expect(asked.filter((path) => !ELSEWHERE.test(path) && !list.includes(`"${path}"`))).toEqual(
        []
    );
});
