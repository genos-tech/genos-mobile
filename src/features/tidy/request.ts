/** What a sheet of a tidy answer is asked. It stays here, as a route carries only words. */
import type { useRouter } from "expo-router";

import type { TidyLine } from "@shared/tidy";

type Router = ReturnType<typeof useRouter>;

let place: { line: TidyLine; allowNone: boolean } | null = null;
let same: TidyLine | null = null;

/** "Move it…" and "Choose a place…". */
export function openTidyPlace(router: Router, line: TidyLine, allowNone: boolean): void {
    place = { line, allowNone };
    router.push("/tidy-place");
}

/** "Compare". */
export function openTidySame(router: Router, line: TidyLine): void {
    same = line;
    router.push("/tidy-same");
}

export const currentPlace = () => place;
export const currentSame = () => same;
