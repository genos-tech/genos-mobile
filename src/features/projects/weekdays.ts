/** A Monday, so day `i` of the week is this plus `i - 1`. */
const MONDAY = Date.UTC(2024, 0, 1);

/** The name of a day of the week, of which 1 is Monday. */
export const weekday = (
    day: number,
    language: string,
    length: "long" | "short" | "narrow"
): string =>
    new Intl.DateTimeFormat(language, { weekday: length, timeZone: "UTC" }).format(
        MONDAY + (day - 1) * 86_400_000
    );
