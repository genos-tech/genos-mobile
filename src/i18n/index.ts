import { getLocales, useLocales } from "expo-localization";

import { ar } from "./ar";
import { en } from "./en";
import { es } from "./es";
import { fr } from "./fr";
import { hi } from "./hi";
import { ja } from "./ja";
import { rightToLeft } from "./right-to-left";
import type { Messages } from "./types";
import { zh } from "./zh";

export type { Messages };

/** To add a language: add its file here, and to `supportedLocales` in `app.config.ts`. */
export const CATALOGS = {
    en,
    ja,
    es,
    fr,
    zh,
    hi,
    ar: rightToLeft(ar),
} satisfies Record<string, Messages>;

export function pickMessages(languageCode: string | null | undefined): Messages {
    return CATALOGS[languageCode as keyof typeof CATALOGS] ?? en;
}

/**
 * The first of the device's languages that the app has, as iOS chooses an app's language and lays
 * it out: a phone set to German, then Arabic, shows Genos in Arabic. With none of them, the first.
 */
export function appLocale<T extends { languageCode: string | null }>(
    locales: readonly T[]
): T | undefined {
    return (
        locales.find(({ languageCode }) => languageCode && languageCode in CATALOGS) ?? locales[0]
    );
}

/** Follows the device (or per-app) language while the app is open. */
export function useMessages(): Messages {
    return pickMessages(appLocale(useLocales())?.languageCode);
}

/** The code of the language the app is shown in. */
export function useLanguage(): keyof typeof CATALOGS {
    const code = appLocale(useLocales())?.languageCode;
    return code && code in CATALOGS ? (code as keyof typeof CATALOGS) : "en";
}

/** For code outside React. */
export function getMessages(): Messages {
    return pickMessages(appLocale(getLocales())?.languageCode);
}
