/** @jest-environment node */
// `shoot` of the simulator check, run by bash with a stand-in for `xcrun`.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = readFileSync(join(__dirname, "..", "scripts", "simulator-check.sh"), "utf8");
const folder = mkdtempSync(join(tmpdir(), "shoot-"));
afterAll(() => rmSync(folder, { recursive: true }));

/** The functions of the script, without what it does with them. */
const functions = script.match(/^\w+\(\) \{\n[\s\S]*?^\}$/gm)!.join("\n");

type Simulator = {
    /** How many times the app is still there when asked, after an uninstall. */
    lingers?: number;
    /** Launches after which the app ends at once. */
    ends?: number[];
    /** What the system's log says of such an end. */
    reason?: string;
    /** Launches after which the app runs and does not say that the screen opened. */
    silent?: number[];
};

const standIn = `
count() { local n; n=$(cat "$folder/$1" 2>/dev/null || echo 0); echo "$((n + \${2:-0}))" | tee "$folder/$1"; }
ended_now() { case " $ENDS " in *" $(count launches) "*) return 0 ;; esac; return 1; }
xcrun() {
    shift # simctl
    case "$1" in
        uninstall) echo "$LINGERS" >"$folder/left"; echo uninstall >>"$folder/calls" ;;
        install) echo install >>"$folder/calls" ;;
        launch) count launches 1 >/dev/null; echo launch >>"$folder/calls" ;;
        get_app_container)
            if [ "\${4:-}" = data ]; then echo "$folder"; return; fi
            echo asked >>"$folder/calls"
            [ "$(count left)" -gt 0 ] || return 1
            count left -1 >/dev/null ;;
        spawn)
            case "$3" in
                launchctl) ended_now || echo "UIKitApplication:$bundle" ;;
                log)
                    echo "Filtering the log data using \\"uninstalling app\\""
                    if ended_now; then echo "$bundle terminated: $REASON"; fi ;;
            esac ;;
    esac
}
# The Mac's list of processes, which has those of the simulator.
pgrep() { ! ended_now; }
# What the app wrote, as PlistBuddy prints it.
preference() {
    echo 'Dict {'
    case " $SILENT " in *" $(count launches) "*) ;; *) ended_now || echo '    genosOpenedScreen = sign-in' ;; esac
    echo '}'
}
drawn() { return 0; }
limited() { shift; "$@"; }
sleep() { :; }
`;

let runs = 0;
function shoot({ lingers = 0, ends = [], reason = "uninstalling app", silent = [] }: Simulator) {
    const here = mkdtempSync(join(folder, `run-${++runs}-`));
    const file = join(here, "run.sh");
    writeFileSync(
        file,
        [
            "set -euo pipefail",
            functions,
            standIn,
            `folder='${here}' out='${here}' device=d app=a bundle=ai.example program=Example`,
            `LINGERS=${lingers} ENDS='${ends.join(" ")}' REASON='${reason}'`,
            `SILENT='${silent.join(" ")}'`,
            "if shoot sign-in light sign-in; then echo passed; else echo failed; fi",
        ]
            .join("\n")
            // No waiting for a record that never comes.
            .replace("SECONDS + 180", "SECONDS + 1")
    );
    const { stdout, stderr } = spawnSync("bash", [file], { encoding: "utf8", timeout: 60_000 });
    const calls = readFileSync(join(here, "calls"), "utf8").trim().split("\n");
    return { said: stdout + stderr, result: stdout.trim().split("\n").at(-1), calls };
}

const times = (calls: string[], what: string) => calls.filter((call) => call === what).length;

test("the app is installed only when the last one is gone", () => {
    const { result, calls } = shoot({ lingers: 3 });
    expect(result).toBe("passed");
    expect(calls.slice(0, calls.indexOf("install"))).toEqual([
        "uninstall",
        "asked",
        "asked",
        "asked",
        "asked",
    ]);
});

test("an app that stays is reported, and the check goes on", () => {
    const { result, said } = shoot({ lingers: 1000 });
    expect(result).toBe("passed");
    expect(said).toContain("NOTE sign-in: the last app is still there");
});

test("an app that an uninstall ended is started once more", () => {
    const { result, said, calls } = shoot({ ends: [1] });
    expect(result).toBe("passed");
    expect(said).toContain("NOTE sign-in: an uninstall ended the app");
    expect(times(calls, "launch")).toBe(2);
});

test("only once more", () => {
    const { result, calls } = shoot({ ends: [1, 2, 3] });
    expect(result).toBe("failed");
    expect(times(calls, "launch")).toBe(2);
});

test("an app that ended for another reason fails", () => {
    const { result, calls } = shoot({ ends: [1], reason: "crashed" });
    expect(result).toBe("failed");
    expect(times(calls, "launch")).toBe(1);
});

test("an app that runs and did not say that its screen opened is asked once more", () => {
    const { result, said, calls } = shoot({ silent: [1] });
    expect(result).toBe("passed");
    expect(said).toContain("NOTE sign-in: the app runs but did not say");
    expect(times(calls, "launch")).toBe(2);
});

test("a screen that never opens fails after that one more try", () => {
    const { result, said, calls } = shoot({ silent: [1, 2, 3] });
    expect(result).toBe("failed");
    expect(said).toContain("FAIL sign-in: the screen 'sign-in' did not open");
    expect(times(calls, "launch")).toBe(2);
});

/** The checks that one of the Macs takes, out of `checks` of them. */
function taken(share: number, shares: number, checks: number): number[] {
    const here = mkdtempSync(join(folder, `run-${++runs}-`));
    const file = join(here, "run.sh");
    writeFileSync(
        file,
        [
            "set -euo pipefail",
            functions,
            "shoot() { return 0; }",
            `out='${here}/out' share=${share} shares=${shares} asked=0 failed=0 taken=''`,
            `for n in $(seq ${checks}); do check "$n" light sign-in; done`,
        ].join("\n")
    );
    spawnSync("bash", [file], { encoding: "utf8", timeout: 60_000 });
    return readFileSync(join(here, "out.txt"), "utf8")
        .split("\n")
        .filter((line) => line.startsWith("PASS "))
        .map((line) => Number(line.slice(5)));
}

test("a check that asks a server here is every Mac's, unless it says one is enough", () => {
    const here = mkdtempSync(join(folder, `run-${++runs}-`));
    const file = join(here, "run.sh");
    writeFileSync(
        file,
        [
            "set -euo pipefail",
            functions,
            "shoot() { return 0; }",
            `out='${here}/out' share=2 shares=5 asked=0 failed=0 taken=''`,
            "check all light ask http://localhost:1",
            "one_mac=1 check one light ask http://localhost:1",
            "check next light ask http://localhost:1",
        ].join("\n")
    );
    expect(spawnSync("bash", [file]).status).toBe(0);
    expect(readFileSync(join(here, "out.txt"), "utf8")).toBe("PASS all\nPASS one\nPASS next\n");
});

test("five Macs take every check once, the one with the tap tests fewer", () => {
    const parts = [1, 2, 3, 4, 5].map((share) => taken(share, 5, 150));
    expect(parts.map((part) => part.length)).toEqual([21, 33, 32, 32, 32]);
    expect(parts.flat().sort((a, b) => a - b)).toEqual(
        Array.from({ length: 150 }, (_, n) => n + 1)
    );
});

test("one Mac alone takes every check", () => {
    expect(taken(1, 1, 30)).toHaveLength(30);
});
