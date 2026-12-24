import { fileKind, shownName, sizeIn } from "@shared/file-kind";

const bytes = (...parts: (string | number[])[]) =>
    new Uint8Array(
        parts.flatMap((part) =>
            typeof part === "string" ? [...part].map((letter) => letter.charCodeAt(0)) : part
        )
    );
const png = (width: number, height: number) => {
    const side = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    return bytes([0x89], "PNG\r\n", [0x1a, 0x0a, 0, 0, 0, 13], "IHDR", side(width), side(height));
};
const jpeg = bytes(
    [0xff, 0xd8, 0xff, 0xe1, 0, 6, 1, 2, 3, 4],
    [0xff, 0xc4, 0, 4, 0, 0],
    [0xff, 0xc2, 0, 17, 8, 0x0b, 0xd0, 0x0f, 0xc0, 3, 0, 0, 0, 0]
);

test.each([
    ["a.png", png(708, 444), "png", { width: 708, height: 444 }],
    ["a.jpg", jpeg, "jpg", { width: 4032, height: 3024 }],
    ["a.gif", bytes("GIF89a", [0xe0, 1, 0x0e, 1]), "gif", { width: 480, height: 270 }],
    [
        "a.webp",
        bytes("RIFF....WEBPVP8X", [10, 0, 0, 0, 0, 0, 0, 0, 0xc3, 2, 0, 0xbb, 1, 0]),
        "webp",
        { width: 708, height: 444 },
    ],
])("%s is drawn, with its size", (name, head, ending, size) => {
    const kind = { fileName: `Genos photo.${ending}`, picture: true, viewable: true, size };
    expect(fileKind(head, name)).toEqual(kind);
    // Whatever it is called.
    expect(fileKind(head, "page.html")).toEqual(kind);
});

test("a photo from an upright phone has its shape as it is seen", () => {
    const photo = (turned: number, order: "II" | "MM") => {
        const two = (n: number) => (order === "II" ? [n, 0] : [0, n]);
        const four = (n: number) => (order === "II" ? [n, 0, 0, 0] : [0, 0, 0, n]);
        const exif = bytes(
            "Exif\0\0",
            order,
            [...two(42), ...four(8), ...two(1)],
            [...(order === "II" ? [0x12, 1] : [1, 0x12]), ...two(3), ...four(1), ...two(turned)]
        );
        return bytes(
            [0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2],
            [...exif],
            [0xff, 0xc0, 0, 17, 8, 0x0b, 0xd0, 0x0f, 0xc0, 3, 0, 0, 0, 0]
        );
    };
    const upright = { width: 3024, height: 4032 };
    const lying = { width: 4032, height: 3024 };
    expect(fileKind(photo(6, "II"), "").size).toEqual(upright);
    expect(fileKind(photo(8, "MM"), "").size).toEqual(upright);
    expect(fileKind(photo(3, "MM"), "").size).toEqual(lying);
});

test("a picture that would use up the memory is not drawn", () => {
    expect(fileKind(png(40_000, 40_000), "a.png")).toMatchObject({
        picture: false,
        viewable: false,
    });
    expect(fileKind(png(0, 5), "a.png").picture).toBe(false);
    // Every frame is read at its full size.
    const gif = bytes("GIF89a", [0x1c, 0x25, 0x1c, 0x25]);
    expect(fileKind(gif, "a.gif")).toMatchObject({ picture: false, viewable: true });
    // Nobody knows how large this one is.
    const cut = jpeg.subarray(0, 12);
    expect(fileKind(cut, "a.jpg")).toMatchObject({ picture: false, viewable: true });
});

const zip = bytes("PK\u0003\u0004....");
const office = bytes([0xd0, 0xcf, 0x11, 0xe0]);
test.each([
    ["report.pdf", bytes("%PDF-1.7"), "Genos file.pdf"],
    ["no ending", bytes("%PDF-1.7"), "Genos file.pdf"],
    ["plan.docx", zip, "Genos file.docx"],
    ["old.XLS", office, "Genos file.xls"],
    ["clip.mov", bytes([0, 0, 0, 20], "ftypqt  "), "Genos file.mov"],
    ["clip", bytes([0, 0, 0, 20], "ftypisom"), "Genos file.mp4"],
    ["photo.heic", bytes([0, 0, 0, 20], "ftypheic"), "Genos file.heic"],
    ["voice.m4a", bytes([0, 0, 0, 20], "ftypM4A "), "Genos file.m4a"],
    ["photo.avif", bytes([0, 0, 0, 20], "ftypavif"), "Genos file.avif"],
    ["song.mp3", bytes("ID3"), "Genos file.mp3"],
    ["list.csv", bytes("a,b"), "Genos file.csv"],
    ["read.md", bytes("# Hello"), "Genos file.txt"],
    // Shown letter by letter.
    ["page.txt", bytes("<html><script>"), "Genos file.txt"],
])("%s may be shown by the system", (name, head, fileName) => {
    expect(fileKind(head, name)).toMatchObject({ fileName, picture: false, viewable: true });
});

test.each([
    ["page.html", bytes("<html><script>"), "Genos file.html"],
    ["page.pdf", bytes("<html><script>"), "Genos file.pdf"],
    ["letter.doc", bytes("<html><script>"), "Genos file.doc"],
    ["photo.png", bytes("<svg onload=x>"), "Genos file.png"],
    ["drawing.svg", bytes("<svg>"), "Genos file.svg"],
    ["page.webarchive", bytes("bplist00"), "Genos file"],
    ["app.mobileconfig", bytes("<?xml"), "Genos file"],
    ["all.zip", zip, "Genos file.zip"],
    ["data.txt", bytes("a", [0], "b"), "Genos file.txt"],
    ["other.bin", bytes([0, 0, 0, 20], "ftypjp2 "), "Genos file.bin"],
    ["empty", bytes(), "Genos file"],
    ["../../genos.db", bytes("SQLite"), "Genos file.db"],
    ["a.b/c", bytes("?"), "Genos file"],
])("%s is only handed on", (name, head, fileName) => {
    expect(fileKind(head, name)).toEqual({ fileName, picture: false, viewable: false });
});

test("the ending of the address counts when the name has none", () => {
    const { fileName, viewable } = fileKind(zip, "Report v1.2", "https://a.example/media/x.docx");
    expect([fileName, viewable]).toEqual(["Genos file.docx", true]);
});

test("a cut or made-up picture does no harm", () => {
    for (let length = 0; length < jpeg.length; length += 1) {
        expect(() => fileKind(jpeg.subarray(0, length), "a.jpg")).not.toThrow();
    }
    // A part that says it has no length at all.
    expect(() => fileKind(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xff]), "")).not.toThrow();
});

test("a name cannot turn itself around or take a second line", () => {
    expect(shownName(" bill\u202efdp.exe\n\u0007 ")).toBe("billfdp.exe");
    expect(shownName("写真 1.png")).toBe("写真 1.png");
    expect(shownName("x".repeat(500))).toHaveLength(200);
});

test("the size the web writes behind an address", () => {
    expect(sizeIn("https://a.example/media/x.png#size=640x480")).toEqual({
        width: 640,
        height: 480,
    });
    for (const none of ["https://a.example/x.png", "x#size=0x5", "x#size=5x", "x#size=1x2x3"]) {
        expect(sizeIn(none)).toBeUndefined();
    }
});
