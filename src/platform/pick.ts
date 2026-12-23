/**
 * The system's pickers for photos and files, and its camera. The two pickers need no permission:
 * the app gets only what was picked.
 *
 * Every picture is written anew before it is used. So it carries nothing of what the camera noted
 * in it, above all not where it was taken.
 */
import { File } from "expo-file-system";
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
/** Written anew as a picture without loss, because they can be see-through or have fine lines. */
const EXACT = ["image/png", "image/webp"];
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

export async function pickFiles(): Promise<Original[]> {
    const { result } = await File.pickFileAsync({ multipleFiles: true });
    return (result ?? []).map((file) => ({
        uri: file.uri,
        name: file.name,
        mime: file.type || "application/octet-stream",
    }));
}

/** Rejects for a picture the system cannot read: it is not sent with what may be in it. */
export async function prepare(original: Original): Promise<Picked> {
    const { uri, name, mime, width, height } = original;
    if (!mime.startsWith("image/") || AS_IT_IS.includes(mime)) return original;
    const exact = EXACT.includes(mime);
    const context = ImageManipulator.manipulate(uri);
    let image = await context.renderAsync();
    try {
        const [across, down] = [image.width, image.height];
        if (Math.max(across, down) > LONGEST) {
            image.release();
            context.resize(across > down ? { width: LONGEST } : { height: LONGEST });
            image = await context.renderAsync();
        }
        const saved = await image.saveAsync({
            format: exact ? SaveFormat.PNG : SaveFormat.JPEG,
            compress: exact ? 1 : 0.85,
        });
        discard(uri);
        const ending = exact ? "png" : "jpg";
        return {
            uri: saved.uri,
            name: `${name.replace(/\.[^.]*$/, "") || "photo"}.${ending}`,
            mime: exact ? "image/png" : "image/jpeg",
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
    const file = new File(uri);
    if (file.exists) file.delete();
}
