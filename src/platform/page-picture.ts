/**
 * Takes a picture of the page in the kept web view (`modules/genos-picture`), when that page stands
 * as it opened (`shared/page-pictures.ts`).
 */
import { requireOptionalNativeModule } from "expo";
import { findNodeHandle, type HostInstance, Platform } from "react-native";

import { PAGE_LOOK, readLook } from "@shared/page-pictures";

import { log } from "./log";

interface Shot {
    /** What the page answered before and after. */
    before: string;
    after: string;
    png: string;
    width: number;
    height: number;
}
interface Native {
    take(inside: number, look: string): Promise<Shot | null>;
}

const native = Platform.OS === "ios" ? requireOptionalNativeModule<Native>("GenosPicture") : null;

export interface Taken {
    png: string;
    width: number;
    height: number;
    /** How the page stood, for the next picture of the same visit. */
    stands: string;
}

/** Of the web view in `around`. `look` is the body of a function that the page is asked with. */
export async function shoot(around: HostInstance | null, look: string): Promise<Shot | null> {
    const tag = native && around ? findNodeHandle(around) : null;
    return native && tag ? native.take(tag, look) : null;
}

/** Null: there is no picture, or not one of how that page opens. Never rejects. */
export async function takePagePicture(
    around: HostInstance | null,
    visit: number,
    first: string | null
): Promise<Taken | null> {
    const start = Date.now();
    try {
        const found = await shoot(around, PAGE_LOOK);
        const stands = found && readLook(found.before, found.after, visit, first);
        if (!found || !stands) return null;
        const { png, width, height } = found;
        log.timing("web_picture.taken", {
            ms: Date.now() - start,
            kb: Math.round(png.length / 1000),
        });
        return { png, width, height, stands };
    } catch {
        log.warn("web_picture.failed", {});
        return null;
    }
}
