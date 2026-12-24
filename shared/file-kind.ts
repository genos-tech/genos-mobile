/**
 * What a file is. It comes from another person, so its name and its stated type prove nothing: the
 * first bytes decide what is shown inside the app, and the name only picks among what they allow.
 */

export interface FileKind {
    /** The file's name on this device: always ours, only the ending says what it is. */
    fileName: string;
    /** Drawn inside a message. */
    picture: boolean;
    /** The system's viewer may show it. Anything else, such as web pages, is only handed on. */
    viewable: boolean;
    /** In pixels as stored, if the first bytes tell. */
    size?: { width: number; height: number };
}

/** Enough for the size of nearly every photo, which comes after its camera data. */
export const HEAD_BYTES = 256 * 1024;
/**
 * Larger ones could use up the memory: they are not drawn in a message. A moving picture is read
 * at its full size, one frame after the other, and any other only as large as it is shown.
 */
const MOST_PIXELS = 100_000_000;
const MOST_PIXELS_MOVING = 4_000_000;

const at = (bytes: Uint8Array, start: number, text: string) =>
    bytes.length >= start + text.length &&
    [...text].every((letter, index) => bytes[start + index] === letter.charCodeAt(0));
const big = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const little = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);

/** Whether the camera was held upright: then the picture is stored lying on its side. */
function isTurned(b: Uint8Array, start: number): boolean {
    if (!at(b, start, "Exif\0\0")) return false;
    const from = start + 6;
    const two = b[from] === 0x49 ? little : big;
    const four = (i: number) =>
        b[from] === 0x49
            ? little(b, i) + little(b, i + 2) * 65_536
            : big(b, i) * 65_536 + big(b, i + 2);
    const list = from + four(from + 4);
    for (let i = 0; i < Math.min(two(b, list), 100); i += 1) {
        const entry = list + 2 + i * 12;
        if (two(b, entry) === 0x0112) return two(b, entry + 8) >= 5 && two(b, entry + 8) <= 8;
    }
    return false;
}

/** A JPEG is a list of parts; one of them starts with the size. */
function jpegSize(b: Uint8Array) {
    let i = 2;
    let turned = false;
    while (i + 9 < b.length && b[i] === 0xff) {
        const mark = b[i + 1]!;
        // C4, C8 and CC are tables, not a start of the picture.
        if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
            const [height, width] = [big(b, i + 5), big(b, i + 7)];
            return turned ? { width: height, height: width } : { width, height };
        }
        if (mark === 0xe1) turned ||= isTurned(b, i + 4);
        i += mark === 0xff ? 1 : 2 + big(b, i + 2);
    }
    return undefined;
}

function webpSize(b: Uint8Array) {
    if (b.length < 30) return undefined;
    if (at(b, 12, "VP8X")) {
        const side = (i: number) => 1 + (b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16));
        return { width: side(24), height: side(27) };
    }
    if (at(b, 12, "VP8L")) {
        return {
            width: 1 + (little(b, 21) & 0x3fff),
            height: 1 + ((little(b, 22) >> 6) | ((b[24]! & 0x0f) << 10)),
        };
    }
    return { width: little(b, 26) & 0x3fff, height: little(b, 28) & 0x3fff };
}

type Picture = { ending: string; size?: { width: number; height: number } };

function pictureOf(b: Uint8Array): Picture | null {
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
        return { ending: "jpg", size: jpegSize(b) };
    }
    if (at(b, 1, "PNG\r\n") && b.length >= 24) {
        const side = (i: number) => big(b, i) * 65_536 + big(b, i + 2);
        return { ending: "png", size: { width: side(16), height: side(20) } };
    }
    if (at(b, 0, "GIF8") && b.length >= 10) {
        return { ending: "gif", size: { width: little(b, 6), height: little(b, 8) } };
    }
    if (at(b, 0, "RIFF") && at(b, 8, "WEBP")) return { ending: "webp", size: webpSize(b) };
    return null;
}

/** The endings that a name may pick, for what the first bytes say it is. */
const ZIP = ["docx", "xlsx", "pptx", "pages", "numbers", "key"];
const OLD_OFFICE = ["doc", "xls", "ppt"];
const TEXT = ["txt", "csv", "tsv", "md", "log"];

/** Endings for the kinds of file that share one container, by the start of their brand. */
const BRANDS: Record<string, string[]> = {
    heic: ["hei", "hev", "mif1", "msf1"],
    avif: ["avif", "avis"],
    m4a: ["M4A", "M4B"],
    mov: ["qt"],
    mp4: ["iso", "mp4", "avc", "M4V", "MSNV", "3g", "dash"],
};
const brandEnding = (b: Uint8Array): string | null =>
    Object.keys(BRANDS).find((ending) => BRANDS[ending]!.some((brand) => at(b, 8, brand))) ?? null;

function viewableEnding(b: Uint8Array, named: string[]): string | null {
    const one = (allowed: string[]) => named.find((ending) => allowed.includes(ending)) ?? null;
    if (at(b, 0, "%PDF-")) return "pdf";
    if (at(b, 4, "ftyp")) return brandEnding(b);
    if (at(b, 0, "RIFF") && at(b, 8, "WAVE")) return "wav";
    if (at(b, 0, "ID3") || (b[0] === 0xff && (b[1]! & 0xe6) === 0xe2)) return "mp3";
    if (at(b, 0, "PK\u0003\u0004")) return one(ZIP);
    if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) {
        return one(OLD_OFFICE);
    }
    if (at(b, 0, "{\\rtf")) return "rtf";
    // Plain text has no sign of its own. As .txt it is shown letter by letter, also if it is a page.
    const text = one(TEXT);
    if (!text || b.subarray(0, 4096).includes(0)) return null;
    return text === "csv" || text === "tsv" ? text : "txt";
}

/** The ending in a name, if it is a plain one. */
const endingOf = (name: string): string =>
    /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1]?.toLowerCase() ?? "";

/** `names`: what it is called, the best one first. The address has an ending when the name lost it. */
export function fileKind(head: Uint8Array, ...names: string[]): FileKind {
    const picture = pictureOf(head);
    if (picture) {
        const { ending, size } = picture;
        const pixels = size ? size.width * size.height : 0;
        const most = ending === "gif" ? MOST_PIXELS_MOVING : MOST_PIXELS;
        const drawn = pixels > 0 && pixels <= most;
        return {
            fileName: `Genos photo.${ending}`,
            picture: drawn,
            // The system's viewer is a program of its own.
            viewable: pixels <= MOST_PIXELS,
            ...(drawn && size && { size }),
        };
    }
    const named = names.map(endingOf);
    const viewable = viewableEnding(head, named);
    const ending = viewable ?? named.find(Boolean);
    return {
        fileName: ending ? `Genos file.${ending}` : "Genos file",
        picture: false,
        viewable: viewable !== null,
    };
}

/**
 * A name as it may be shown: on one line, and without the invisible signs that turn text around,
 * with which "exe.fdp" can look like "pdf.exe".
 */
export function shownName(name: string): string {
    return name
        .replace(
            /[\u0000-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g,
            ""
        )
        .trim()
        .slice(0, 200);
}

/** The web writes a picture's size behind its address, so its place is known before it is there. */
export function sizeIn(address: string): { width: number; height: number } | undefined {
    const found = /#size=(\d{1,5})x(\d{1,5})$/.exec(address);
    const [width, height] = [Number(found?.[1]), Number(found?.[2])];
    return width > 0 && height > 0 ? { width, height } : undefined;
}
