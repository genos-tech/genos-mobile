/**
 * The system's pickers for photos and files, and its camera. The two pickers need no permission:
 * the app gets only what was picked.
 *
 * Every picture is written anew before it is used. So it carries nothing of what the camera noted
 * in it, above all not where it was taken.
 */
import { requireNativeModule } from "expo";
import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

import type { Picked } from "@shared/outgoing";

/** What came out of a picker. The original is deleted once it is ready. */
export interface Original {
    uri: string;
    name: string;
    mime: string;
    /** In pixels, where the picker says. */
    width?: number;
    height?: number;
}

/** Enough to read a page, and the system can hold it in memory. */
const LONGEST = 4096;
/** These can be see-through. Every other picture becomes a JPEG. */
const SAME: Record<string, [SaveFormat, string]> = {
    "image/png": [SaveFormat.PNG, "png"],
    "image/webp": [SaveFormat.WEBP, "webp"],
};
/** A GIF would stop moving, and has no place for a place. An SVG is a text. */
const AS_IT_IS = ["image/gif", "image/svg+xml"];

const originalOf = (asset: ImagePicker.ImagePickerAsset): Original => ({
    uri: asset.uri,
    name: asset.fileName || "photo.jpg",
    mime: asset.mimeType ?? "image/jpeg",
    width: asset.width,
    height: asset.height,
});

export async function pickPhotos(most: number): Promise<Original[]> {
    const { assets } = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        orderedSelection: true,
        selectionLimit: most,
        exif: false,
    });
    return (assets ?? []).map(originalOf);
}

/** Null when the person does not let the app use the camera. */
export async function takePhoto(): Promise<Original[] | null> {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync();
    if (!granted) return null;
    const { assets } = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        exif: false,
    });
    return (assets ?? []).map(originalOf);
}

/**
 * One picture for a person or a group. The person cuts a square out of it. Empty when they chose
 * none, null when they do not let the app use the camera.
 */
export async function pickSquare(from: "photos" | "camera"): Promise<Original[] | null> {
    const options = {
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        exif: false,
    } satisfies ImagePicker.ImagePickerOptions;
    if (from === "photos") {
        return ((await ImagePicker.launchImageLibraryAsync(options)).assets ?? []).map(originalOf);
    }
    const { granted } = await ImagePicker.requestCameraPermissionsAsync();
    if (!granted) return null;
    return ((await ImagePicker.launchCameraAsync(options)).assets ?? []).map(originalOf);
}

/** Sharp on every screen that shows a picture of a person. */
const SIDE = 512;

/** Written anew, small and square, also when the system did not let the person cut it. */
export async function prepareSquare({ uri, mime }: Original): Promise<Picked> {
    const [format, ending] = SAME[mime] ?? [SaveFormat.JPEG, "jpg"];
    const context = ImageManipulator.manipulate(uri);
    const whole = await context.renderAsync();
    const { width, height } = whole;
    whole.release();
    const side = Math.min(width, height);
    context
        .crop({
            originX: Math.floor((width - side) / 2),
            originY: Math.floor((height - side) / 2),
            width: side,
            height: side,
        })
        .resize({ width: Math.min(side, SIDE) });
    const image = await context.renderAsync();
    try {
        const saved = await image.saveAsync({ format, compress: 0.85 });
        discard(uri);
        return {
            uri: saved.uri,
            name: `profile.${ending}`,
            mime: mime in SAME ? mime : "image/jpeg",
        };
    } finally {
        image.release();
        context.release();
    }
}

/** Asked before a file is read, which takes it into memory whole. */
export const sizeOf = (uri: string): number => new File(uri).size ?? 0;

export const bytesOf = (uri: string): Promise<Uint8Array> => new File(uri).bytes();

/**
 * `File.pickFileAsync` of the library, without its last step: that one takes a document that is
 * really a folder, such as some presentations, for a cancelled choice and drops the others too.
 */
const system = requireNativeModule<{
    pickFileAsync(options: { multipleFiles: true }): Promise<{ uri: string }[]>;
}>("FileSystem");

const isFolder = (uri: string) => uri.endsWith("/");

export async function pickFiles(): Promise<Original[]> {
    const picked = await system.pickFileAsync({ multipleFiles: true }).catch((error: unknown) => {
        if ((error as { code?: string }).code === "ERR_FILE_PICKING_CANCELLED") return [];
        throw error;
    });
    const originals = picked.map(({ uri }) => {
        if (isFolder(uri)) return { uri, name: new Directory(uri).name, mime: "" };
        const file = new File(uri);
        return { uri, name: file.name, mime: file.type || "application/octet-stream" };
    });
    return originals.map((original) => ({ ...original, uri: toOwnFolder(original.uri) }));
}

const own = () => new Directory(Paths.cache, "picked");
let count = 0;

/** A folder for something that comes in, not made yet. `discardAll` knows it. */
export const newPlace = () => new Directory(own(), `${Date.now()}-${++count}`);

/**
 * The library asks the system for a copy, and Apple says only that it is temporary, not where it
 * is. So it moves at once to a place that `discardAll` knows.
 */
function toOwnFolder(uri: string): string {
    try {
        const place = newPlace();
        place.create({ intermediates: true });
        const copy = isFolder(uri) ? new Directory(uri) : new File(uri);
        copy.moveSync(place);
        return copy.uri;
    } catch {
        // Used where it is, and deleted from there once it is added.
        return uri;
    }
}

/**
 * Rejects for a picture the system cannot read: it is not sent with what may be in it. Also for a
 * document that is a folder.
 */
export async function prepare(original: Original): Promise<Picked> {
    const { uri, name, mime, width, height } = original;
    if (isFolder(uri)) throw new Error("a folder");
    if (!mime.startsWith("image/") || AS_IT_IS.includes(mime)) return original;
    const [format, ending] = SAME[mime] ?? [SaveFormat.JPEG, "jpg"];
    const context = ImageManipulator.manipulate(uri);
    let image = await context.renderAsync();
    try {
        const [across, down] = [image.width, image.height];
        if (Math.max(across, down) > LONGEST) {
            image.release();
            context.resize(across > down ? { width: LONGEST } : { height: LONGEST });
            image = await context.renderAsync();
        }
        const saved = await image.saveAsync({ format, compress: 0.85 });
        discard(uri);
        return {
            uri: saved.uri,
            name: `${name.replace(/\.[^.]*$/, "") || "photo"}.${ending}`,
            mime: mime in SAME ? mime : "image/jpeg",
            width: saved.width || width,
            height: saved.height || height,
        };
    } finally {
        image.release();
        context.release();
    }
}

/** A copy of a picker that is not needed any more. */
export function discard(uri: string): void {
    const copy = isFolder(uri) ? new Directory(uri) : new File(uri);
    if (copy.exists) copy.delete();
}

let held = 0;

/**
 * While what was picked is still on its way somewhere: it is not cleared away when the data of
 * another team opens. Call the answer when it is done.
 */
export function keepPicked(): () => void {
    held += 1;
    let done = false;
    return () => {
        if (!done) held -= 1;
        done = true;
    };
}

export const pickedInUse = () => held > 0;

/**
 * Everything the pickers and the writing anew left, had the app been closed in the middle of one.
 * Only while nothing is being picked.
 */
export function discardAll(): void {
    let problem: unknown;
    const attempt = (work: () => void) => {
        try {
            work();
        } catch (error) {
            problem = error;
        }
    };
    const remove = (folder: Directory) =>
        attempt(() => {
            if (folder.exists) folder.delete();
        });
    remove(own());
    remove(new Directory(Paths.cache, "ImagePicker"));
    remove(new Directory(Paths.cache, "ImageManipulator"));
    attempt(() => inboxes().forEach(remove));
    if (problem) throw problem;
}

/**
 * Where iOS puts the copies of its file picker: "<bundle identifier>-Inbox" in the app's temporary
 * folder. The name is not in Apple's documentation, so every folder there with that ending counts.
 * Nothing but the system makes one.
 */
function inboxes(): Directory[] {
    const temporary = new Directory(Paths.document, "..", "tmp");
    if (!temporary.exists) return [];
    return temporary
        .list()
        .filter(
            (one): one is Directory => one instanceof Directory && one.name.endsWith("-Inbox")
        );
}
