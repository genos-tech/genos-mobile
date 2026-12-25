/** @jest-environment node */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";

const script = join(__dirname, "..", "scripts", "check-picture.mjs");
const folder = mkdtempSync(join(tmpdir(), "picture-"));
afterAll(() => rmSync(folder, { recursive: true }));

const WIDTH = 100;
const HEIGHT = 200;
type Colour = [number, number, number];
type Paint = (x: number, y: number) => Colour;

function chunk(type: string, data: Buffer) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const named = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(named));
    return Buffer.concat([length, named, sum]);
}

/** The byte a PNG filter predicts from its neighbours: left, above and above left. */
function predicted(filter: number, a: number, b: number, c: number) {
    if (filter === 1) return a;
    if (filter === 2) return b;
    if (filter === 3) return (a + b) >> 1;
    if (filter !== 4) return 0;
    const off = (near: number) => Math.abs(a + b - c - near);
    const pa = off(a);
    const pb = off(b);
    const pc = off(c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** A PNG as the simulator writes one. `filters`: the PNG filter of each line, in turn. */
function png(paint: Paint, { alpha = true, deep = false, filters = [0] } = {}) {
    const channels = alpha ? 4 : 3;
    const wide = deep ? 2 : 1;
    const pixel = channels * wide;
    const lines: Buffer[] = [];
    let above = Buffer.alloc(WIDTH * pixel);
    for (let y = 0; y < HEIGHT; y++) {
        const line = Buffer.alloc(WIDTH * pixel);
        for (let x = 0; x < WIDTH; x++) {
            [...paint(x, y), 255].slice(0, channels).forEach((value, channel) => {
                const at = x * pixel + channel * wide;
                line.fill(value, at, at + wide);
            });
        }
        const filter = filters[y % filters.length]!;
        const out = Buffer.alloc(1 + line.length);
        out[0] = filter;
        line.forEach((value, at) => {
            const a = at >= pixel ? line[at - pixel]! : 0;
            const c = at >= pixel ? above[at - pixel]! : 0;
            out[1 + at] = (value - predicted(filter, a, above[at]!, c)) & 255;
        });
        lines.push(out);
        above = line;
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(WIDTH, 0);
    header.writeUInt32BE(HEIGHT, 4);
    header[8] = deep ? 16 : 8;
    header[9] = alpha ? 6 : 2;
    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk("IHDR", header),
        chunk("IDAT", deflateSync(Buffer.concat(lines))),
        chunk("IEND", Buffer.alloc(0)),
    ]);
}

function check(bytes: Buffer) {
    const file = join(folder, "picture.png");
    writeFileSync(file, bytes);
    return spawnSync(process.execPath, [script, file], { encoding: "utf8" }).status;
}

const white: Colour = [255, 255, 255];
const dark: Colour = [13, 11, 17];
const inside = (x: number, y: number, top: number, height: number) =>
    y >= top && y < top + height && x >= 10 && x < 40;

test.each([white, dark])("a screen of one colour (%i, %i, %i) is empty", (...colour) => {
    expect(check(png(() => colour as Colour))).toBe(1);
});

test("the status bar and the line at the bottom are not the screen", () => {
    const bars: Paint = (x, y) => (inside(x, y, 4, 8) || inside(x, y, 194, 2) ? dark : white);
    expect(check(png(bars))).toBe(1);
});

test("a shade no eye can tell apart is not something drawn", () => {
    expect(check(png((x, y) => (inside(x, y, 80, 20) ? [250, 250, 250] : white)))).toBe(1);
});

test("a little text is a screen", () => {
    expect(check(png((x, y) => (inside(x, y, 80, 2) ? dark : white)))).toBe(0);
    expect(check(png((x, y) => (inside(x, y, 80, 2) ? white : dark)))).toBe(0);
});

test.each([
    { alpha: false },
    { alpha: true, filters: [1, 2, 3, 4, 0] },
    { alpha: false, filters: [4, 3, 2, 1] },
    { deep: true, filters: [0, 1, 2, 3, 4] },
])("reads %j", (how) => {
    const text: Paint = (x, y) => (inside(x, y, 80, 2) ? [200, 30, 90] : white);
    expect(check(png(text, how))).toBe(0);
    expect(check(png(() => [200, 30, 90], how))).toBe(1);
});

test("a file it cannot read is neither", () => {
    expect(check(Buffer.from("not a picture"))).toBe(2);
});
