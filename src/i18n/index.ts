import { getLocales, useLocales } from "expo-localization";

import { en } from "./en";
import { ja } from "./ja";
import type { Messages } from "./types";

export type { Messages };

/** To add a language: add its file here, and to `supportedLocales` in `app.config.ts`. */
export const CATALOGS = { en, ja } satisfies Record<string, Messages>;

export function pickMessages(languageCode: string | null | undefined): Messages {
    return CATALOGS[languageCode as keyof typeof CATALOGS] ?? en;
}

/** Follows the device (or per-app) language while the app is open. */
export function useMessages(): Messages {
    return pickMessages(useLocales()[0]?.languageCode);
}

/** For code outside React. */
export function getMessages(): Messages {
    return pickMessages(getLocales()[0]?.languageCode);
}
