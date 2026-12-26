/** What was shared into Genos from another app (`modules/genos-share`). */
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import { newPlace, type Original } from "./pick";

export interface SharedIn {
    text: string;
    /** The address of a page, or empty. */
    link: string;
    files: Original[];
    /** So many could not be read. */
    missed: number;
}

interface Native {
    take(folder: string): Promise<SharedIn | null>;
    clear(): Promise<boolean>;
}

const native = Platform.OS === "ios" ? requireOptionalNativeModule<Native>("GenosShare") : null;

/** The earliest that waits, once. Its files are ours from then on, among what was picked. */
export const takeShared = async (): Promise<SharedIn | null> =>
    (await native?.take(newPlace().uri)) ?? null;

/** At a sign-out: nothing that waits is for the next person. */
export async function clearShared(): Promise<void> {
    if ((await native?.clear()) === false) throw new Error("what was shared is still there");
}
