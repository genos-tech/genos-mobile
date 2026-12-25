/** GIF search, through the server as the web does it. The key stays there. */

export interface Gif {
    id: string;
    title: string;
    /** The whole GIF: what a message names. */
    url: string;
    /** A light one for a grid. */
    preview: string;
    width: number;
    height: number;
}

export interface GifPage {
    gifs: Gif[];
    /** Where the next page starts, or "" when there is no more. */
    next: string;
}

export const GIF_PATH = "/api/v2/gif/search/";
export const GIF_PAGE = 24;

const whole = (value: unknown) =>
    typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0;

export function readGifs(answer: unknown): GifPage {
    const { results, next } = (answer ?? {}) as { results?: unknown; next?: unknown };
    const seen = new Set<string>();
    const gifs = (Array.isArray(results) ? results : []).flatMap((one): Gif[] => {
        const { id, title, url, previewUrl, width, height } = (one ?? {}) as Record<
            string,
            unknown
        >;
        if (typeof id !== "string" || typeof url !== "string" || !url || seen.has(id)) return [];
        seen.add(id);
        return [
            {
                id,
                title: typeof title === "string" ? title : "",
                url,
                preview: typeof previewUrl === "string" && previewUrl ? previewUrl : url,
                width: whole(width),
                height: whole(height),
            },
        ];
    });
    return { gifs, next: typeof next === "string" ? next : "" };
}

/**
 * The address a message keeps. The web writes the size behind it, so that a row has its height
 * before the picture is there.
 */
export function gifAddress({ url, width, height }: Pick<Gif, "url" | "width" | "height">): string {
    if (!width || !height || url.includes("#") || width > 99999 || height > 99999) return url;
    return `${url}#size=${width}x${height}`;
}

/** The same small GIF without movement: the service names that one with `_s`. */
export const stillOf = (preview: string): string =>
    preview.replace(/\/(\d+w|giphy)\.gif(?=$|\?)/, "/$1_s.gif");
