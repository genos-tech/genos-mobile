// Whether a screenshot of the simulator shows a screen. The status bar at the top and the home
// indicator at the bottom are left out; the rest must not be all one colour.
// Ends with 0 if something is drawn, 1 if the picture is empty, 2 if it cannot be read.
// Usage: node check-picture.mjs <picture.png>
import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

/** The parts of the height that the system draws over any app. */
const TOP = 0.08;
const BOTTOM = 0.05;
/** How far a colour must be from the background to be something drawn, of 255. */
const SHADE = 8;
/** The sparsest screen has several times as much drawn as this part of the pixels. */
const LEAST = 0.001;

/** The PNG's size and bytes. Only what the simulator writes: RGB or RGBA, not interlaced. */
function read(file) {
    const bytes = readFileSync(file);
    if (bytes.toString("latin1", 1, 4) !== "PNG") throw new Error("not a PNG");
    let header;
    const data = [];
    for (let at = 8; at < bytes.length; ) {
        const length = bytes.readUInt32BE(at);
        const type = bytes.toString("latin1", at + 4, at + 8);
        const body = bytes.subarray(at + 8, at + 8 + length);
        if (type === "IHDR") header = body;
        if (type === "IDAT") data.push(body);
        at += length + 12;
    }
    const [depth, colours, , , interlaced] = header.subarray(8);
    const channels = { 2: 3, 6: 4 }[colours];
    if (!channels || (depth !== 8 && depth !== 16) || interlaced) {
        throw new Error("a kind of PNG this does not read");
    }
    return {
        width: header.readUInt32BE(0),
        height: header.readUInt32BE(4),
        /** Bytes of one channel, and of one pixel. The first byte of a channel is its value. */
        wide: depth / 8,
        pixel: (channels * depth) / 8,
        lines: inflateSync(Buffer.concat(data)),
    };
}

/** Takes each line's filter off, in place, and returns the pixels alone. */
function unfiltered({ width, height, pixel, lines }) {
    const length = width * pixel;
    if (lines.length !== height * (length + 1)) throw new Error("the picture is cut short");
    const pixels = Buffer.alloc(height * length);
    for (let y = 0; y < height; y++) {
        const filter = lines[y * (length + 1)];
        for (let x = 0; x < length; x++) {
            const at = y * length + x;
            const a = x >= pixel ? pixels[at - pixel] : 0;
            const b = y ? pixels[at - length] : 0;
            const c = x >= pixel && y ? pixels[at - length - pixel] : 0;
            let predicted = 0;
            if (filter === 1) predicted = a;
            else if (filter === 2) predicted = b;
            else if (filter === 3) predicted = (a + b) >> 1;
            else if (filter === 4) {
                const pa = Math.abs(b - c);
                const pb = Math.abs(a - c);
                const pc = Math.abs(a + b - c - c);
                predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
            } else if (filter) throw new Error("an unknown filter");
            pixels[at] = lines[y * (length + 1) + 1 + x] + predicted;
        }
    }
    return pixels;
}

function drawn(file) {
    const picture = read(file);
    const { width, height, wide, pixel } = picture;
    const pixels = unfiltered(picture);
    const first = Math.floor(height * TOP);
    const after = Math.ceil(height * (1 - BOTTOM));
    const colour = (at) => (pixels[at] << 16) | (pixels[at + wide] << 8) | pixels[at + 2 * wide];
    // The background is the colour most of the pixels have.
    const counts = new Map();
    for (let y = first; y < after; y++) {
        for (let x = 0; x < width; x++) {
            const seen = colour((y * width + x) * pixel);
            counts.set(seen, (counts.get(seen) ?? 0) + 1);
        }
    }
    let background = 0;
    let most = 0;
    for (const [seen, count] of counts) if (count > most) [background, most] = [seen, count];
    const far = (seen) =>
        [16, 8, 0].some((s) => Math.abs(((seen >> s) & 255) - ((background >> s) & 255)) > SHADE);
    let other = 0;
    for (const [seen, count] of counts) if (far(seen)) other += count;
    return other >= width * (after - first) * LEAST;
}

try {
    process.exitCode = drawn(process.argv[2]) ? 0 : 1;
} catch (error) {
    console.error(`check-picture: ${error.message}`);
    process.exitCode = 2;
}
