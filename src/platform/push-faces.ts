/**
 * Copies of people's pictures for the notifications about them: the notification extension cannot
 * read the app's own files (`modules/genos-push`). Only pictures the app has shown are kept.
 */
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

interface Native {
    isBuilt(): boolean;
    keepFace(userId: string, file: string): Promise<void>;
    removeFaces(): Promise<boolean>;
}

const native = Platform.OS === "ios" ? requireOptionalNativeModule<Native>("GenosPush") : null;

/** What was copied since the app started, so a picture shown often is copied once. */
const kept = new Map<string, string>();

export function keepFace(userId: string, file: string): void {
    if (!native?.isBuilt() || kept.get(userId) === file) return;
    kept.set(userId, file);
    native.keepFace(userId, file).catch(() => kept.delete(userId));
}

/** The copies are gone, as after a sign-out: the next ones are made again. */
export function forgetKeptFaces(): void {
    kept.clear();
}

/**
 * Deletes the copies, when the person has left a team: they are kept by person, not by team, so all
 * of them go, and the next pictures shown are copied again. One that will not go is tried again by
 * the native side, at the next start and before the next copy.
 */
export async function removeFaces(): Promise<void> {
    if (!native?.isBuilt()) return;
    await native.removeFaces().catch(() => false);
    forgetKeptFaces();
}
