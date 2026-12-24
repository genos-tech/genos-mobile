import { File, Paths } from "expo-file-system";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { discard, discardAll, pickFiles, prepare, takePhoto } from "@/platform/pick";

const mockSystem = { pickFileAsync: jest.fn() };
jest.mock("expo", () => ({
    requireNativeModule: () => ({
        pickFileAsync: (options: object) => mockSystem.pickFileAsync(options),
    }),
}));

const mockSaved: { format: string }[] = [];
const mockSize = { width: 6000, height: 3000 };
const mockResize = jest.fn();
jest.mock("expo-image-manipulator", () => ({
    SaveFormat: { PNG: "png", JPEG: "jpeg", WEBP: "webp" },
    ImageManipulator: {
        manipulate: (uri: string) => ({
            resize: mockResize,
            release: jest.fn(),
            renderAsync: async () => {
                if (uri.includes("broken")) throw new Error("no picture");
                return {
                    ...mockSize,
                    release: jest.fn(),
                    saveAsync: async (options: { format: string }) => {
                        mockSaved.push(options);
                        return { uri: "file:///new", width: 4096, height: 2048 };
                    },
                };
            },
        }),
    },
}));
const mockCamera = { granted: true, launch: jest.fn(async () => ({ assets: null })) };
jest.mock("expo-image-picker", () => ({
    requestCameraPermissionsAsync: async () => mockCamera,
    launchCameraAsync: () => mockCamera.launch(),
}));

const at = (name: string) => pathToFileURL(join(String(Paths.cache), name)).href;
beforeEach(() => {
    mkdirSync(String(Paths.cache), { recursive: true });
    mockSaved.length = 0;
    mockResize.mockClear();
});
const original = (name: string, mime: string) => {
    writeFileSync(join(String(Paths.cache), name), "x");
    return { uri: at(name), name, mime };
};

test.each([
    ["IMG_1.HEIC", "image/heic", "IMG_1.jpg", "image/jpeg"],
    ["photo.jpg", "image/jpeg", "photo.jpg", "image/jpeg"],
    ["scan.tiff", "image/tiff", "scan.jpg", "image/jpeg"],
    ["logo.png", "image/png", "logo.png", "image/png"],
    ["shot.webp", "image/webp", "shot.webp", "image/webp"],
])("%s is written anew, not larger than needed", async (name, mime, newName, newMime) => {
    const file = original(name, mime);
    expect(await prepare(file)).toEqual({
        uri: "file:///new",
        name: newName,
        mime: newMime,
        width: 4096,
        height: 2048,
    });
    expect(mockResize).toHaveBeenCalledWith({ width: 4096 });
    // The original with its place is gone.
    expect(new File(file.uri).exists).toBe(false);
});

test("a picture that cannot be read is not sent as it is", async () => {
    await expect(prepare(original("broken.jpg", "image/jpeg"))).rejects.toThrow();
});

test.each([
    ["move.gif", "image/gif"],
    ["film.mov", "video/quicktime"],
    ["hours.pdf", "application/pdf"],
])("%s goes as it is", async (name, mime) => {
    const file = original(name, mime);
    expect(await prepare(file)).toBe(file);
    expect(mockSaved).toEqual([]);
});

test("a document that is a folder is refused, and the others stay", async () => {
    const { uri } = original("hours.pdf", "application/pdf");
    mkdirSync(join(String(Paths.cache), "talk.key"), { recursive: true });
    const folder = `${at("talk.key")}/`;
    mockSystem.pickFileAsync.mockResolvedValue([{ uri }, { uri: folder }]);
    const [pdf, talk] = await pickFiles();
    expect(pdf).toMatchObject({ name: "hours.pdf" });
    await expect(prepare(talk!)).rejects.toThrow();
    discard(talk!.uri);
    expect(existsSync(fileURLToPath(talk!.uri))).toBe(false);
    expect(readFileSync(new URL(pdf!.uri), "utf8")).toBe("x");
});

test("wherever the system put its copies, they move to a folder that is emptied", async () => {
    const somewhere = mkdtempSync(join(tmpdir(), "somewhere-"));
    const copies = ["one", "two"].map((folder) => {
        mkdirSync(join(somewhere, folder));
        // Two documents with one name are two documents.
        writeFileSync(join(somewhere, folder, "hours.pdf"), folder);
        return pathToFileURL(join(somewhere, folder, "hours.pdf")).href;
    });
    mockSystem.pickFileAsync.mockResolvedValue(copies.map((uri) => ({ uri })));
    const picked = await pickFiles();
    expect(picked.map(({ name }) => name)).toEqual(["hours.pdf", "hours.pdf"]);
    expect(picked.map(({ uri }) => readFileSync(new URL(uri), "utf8"))).toEqual(["one", "two"]);
    expect(copies.some((uri) => existsSync(new URL(uri)))).toBe(false);
    discardAll();
    expect(picked.some(({ uri }) => existsSync(new URL(uri)))).toBe(false);
    rmSync(somewhere, { recursive: true });
});

test("a copy that cannot be moved is used where it is", async () => {
    const uri = at("gone.pdf");
    mockSystem.pickFileAsync.mockResolvedValue([{ uri }]);
    expect(await pickFiles()).toMatchObject([{ uri, name: "gone.pdf" }]);
    discardAll();
});

test("nothing chosen is no error; anything else is", async () => {
    mockSystem.pickFileAsync.mockRejectedValueOnce(
        Object.assign(new Error("x"), { code: "ERR_FILE_PICKING_CANCELLED" })
    );
    expect(await pickFiles()).toEqual([]);
    mockSystem.pickFileAsync.mockRejectedValueOnce(new Error("full"));
    await expect(pickFiles()).rejects.toThrow("full");
});

test("the camera is not opened without the person's yes", async () => {
    mockCamera.granted = false;
    expect(await takePhoto()).toBeNull();
    expect(mockCamera.launch).not.toHaveBeenCalled();
    mockCamera.granted = true;
    expect(await takePhoto()).toEqual([]);
});
