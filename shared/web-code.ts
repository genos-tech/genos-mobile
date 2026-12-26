/**
 * The web screens' code, kept on the phone across app starts (MIP-3847). The app stores files of
 * the web app and nothing else: a file named by its content, under `/assets/`, whose hash is the
 * one the build published. At each start a page of the web app (`/app/code-boot.html`) asks for
 * them, checks each hash again and puts them where the web app's own worker serves them from.
 */

/** A code file of the web app. No folder below `/assets/`, so no way out of it. */
export const CODE_PATH = /^\/assets\/[\w.-]+\.(js|css)$/;
const HASH = /^[0-9a-f]{64}$/;

/** Path, SHA-256 of the file in hex, the file. */
export type CodeFile = [path: string, sha256: string, text: string];

/** What the app tells the page that asked for the code. */
export type ToBootWeb = { type: "code"; files: CodeFile[] } | { type: "code-done" };

/** About as much as one message carries; a larger file goes alone. */
const MOST_AT_ONCE = 1_000_000;

/** The one page of the web app that asks for the code and is given it. */
export const BOOT_PATH = "/app/code-boot.html";

export const bootPath = (next: string): string => `${BOOT_PATH}?next=${encodeURIComponent(next)}`;

/** The build's list of its files and their hashes (`build-hashes.json`); null: not one. */
export function readHashes(data: unknown): Map<string, string> | null {
    const files = (data as { files?: unknown } | null)?.files;
    if (!files || typeof files !== "object") return null;
    return new Map(
        Object.entries(files).filter(
            (one): one is [string, string] =>
                CODE_PATH.test(one[0]) && typeof one[1] === "string" && HASH.test(one[1])
        )
    );
}

export const codeLine = (file: CodeFile): string => JSON.stringify(file);

/** A line of the stored file; null for one that is half written or not a code file. */
export function readCodeLine(line: string): CodeFile | null {
    try {
        const [path, sha256, text] = JSON.parse(line) as unknown[];
        return typeof path === "string" &&
            CODE_PATH.test(path) &&
            typeof sha256 === "string" &&
            HASH.test(sha256) &&
            typeof text === "string"
            ? [path, sha256, text]
            : null;
    } catch {
        return null;
    }
}

/** The files in messages of a size the view takes well. */
export function inMessages(files: CodeFile[]): CodeFile[][] {
    const messages: CodeFile[][] = [];
    let size = MOST_AT_ONCE;
    for (const file of files) {
        if (size + file[2].length > MOST_AT_ONCE) {
            messages.push([]);
            size = 0;
        }
        messages.at(-1)!.push(file);
        size += file[2].length;
    }
    return messages;
}
