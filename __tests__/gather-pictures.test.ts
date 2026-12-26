/** @jest-environment node */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(__dirname, "..", "scripts", "gather-pictures.mjs");
const folder = mkdtempSync(join(tmpdir(), "gather-"));
afterAll(() => rmSync(folder, { recursive: true }));

let runs = 0;
function gather(lists: string[], pictures: string[]) {
    const listFolder = join(folder, `lists-${++runs}`);
    const pictureFolder = join(folder, `pictures-${runs}`);
    mkdirSync(listFolder);
    mkdirSync(pictureFolder);
    lists.forEach((list, at) => writeFileSync(join(listFolder, `pictures-${at + 1}.txt`), list));
    pictures.forEach((name) => writeFileSync(join(pictureFolder, `${name}.png`), ""));
    const { status, stdout } = spawnSync(process.execPath, [script, listFolder, pictureFolder], {
        encoding: "utf8",
    });
    return { status, said: stdout.trim().split("\n") };
}

test("every screen passed in one of the parts", () => {
    expect(gather(["PASS a\nOTHER b\n", "OTHER a\nPASS b\n"], ["a", "b"])).toEqual({
        status: 0,
        said: ["2 of 2 screens passed."],
    });
});

test("a picture that two parts took counts once", () => {
    expect(gather(["PASS a\n", "PASS a\n"], ["a"]).status).toBe(0);
    expect(gather(["PASS a\n", "FAIL a\n"], ["a"]).status).toBe(1);
});

test.each([
    ["it failed", ["FAIL a\n"], ["a"], "FAIL a"],
    ["its part gave up", ["SKIP a\n"], [], "SKIP a: six screens of its part failed already."],
    ["its part ended early", ["OTHER a\n", ""], [], "FAIL a: no part took it."],
    ["its picture is gone", ["PASS a\n"], [], "FAIL a: its picture is not there."],
])("not when %s", (_, lists, pictures, line) => {
    expect(gather(lists, pictures)).toEqual({ status: 1, said: [line, "0 of 1 screens passed."] });
});

test("no list at all is a failure", () => {
    expect(gather([], []).status).toBe(1);
});
