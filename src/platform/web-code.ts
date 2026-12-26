/**
 * The web screens' code on the phone (MIP-3847; `shared/web-code.ts`). One file in the cache
 * folder, which the system may empty and never backs up. It holds code of the public web app and
 * nothing of anybody, so sign-out leaves it.
 *
 * What goes into it comes from genosai.dev alone, by the app's own request: the page in the web
 * view names files, and only a name in the build's own list is fetched, and kept only when the
 * bytes have the hash of that list.
 */
import * as Crypto from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";

import { type CodeFile, codeLine, readCodeLine, readHashes } from "@shared/web-code";
import { pageUrl } from "@shared/web-part";

import { log } from "./log";

/** Of all the files together, in characters. The web screens take about a third of it. */
export const MOST_CODE = 32_000_000;
/** Files asked for at once. */
const AT_ONCE = 6;

const folder = () => new Directory(Paths.cache, "web-code");
const stored = () => new File(folder(), "code.jsonl");

async function hashOf(text: string): Promise<string> {
    const bytes = new TextEncoder().encode(text);
    const hash = new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes));
    return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A redirect is refused, so what comes is what this address of ours holds. */
async function fetchText(path: string): Promise<string> {
    const reply = await fetch(pageUrl(path), { credentials: "omit", redirect: "error" });
    if (!reply.ok) throw new Error(`web code: ${reply.status}`);
    return reply.text();
}

export async function storedCode(): Promise<CodeFile[]> {
    try {
        const file = stored();
        if (!file.exists) return [];
        const lines = (await file.text()).split("\n");
        return lines.map(readCodeLine).filter((one) => one !== null);
    } catch {
        log.warn("web_code.unreadable", {});
        return [];
    }
}

async function keep(paths: string[]): Promise<void> {
    const have = new Map((await storedCode()).map((file) => [file[0], file]));
    // A file is named by its content: with every named one here, there is nothing to ask for.
    if (paths.every((path) => have.has(path))) return;
    const hashes = readHashes(JSON.parse(await fetchText("/build-hashes.json")));
    if (!hashes) return;
    const wanted = [...new Set(paths)].filter((path) => hashes.has(path));
    const found = new Map<string, CodeFile>();
    const missing: string[] = [];
    for (const path of wanted) {
        const file = have.get(path);
        if (file && file[1] === hashes.get(path)) found.set(path, file);
        else missing.push(path);
    }
    // Nothing new, and nothing of an old release to drop.
    if (missing.length === 0 && found.size === have.size) return;

    const fetchNext = async () => {
        for (let path = missing.pop(); path !== undefined; path = missing.pop()) {
            // A file that did not come, or came changed or cut short, is left out.
            try {
                const text = await fetchText(path);
                const hash = await hashOf(text);
                if (hash === hashes.get(path)) found.set(path, [path, hash, text]);
                else log.warn("web_code.refused", {});
            } catch {
                log.warn("web_code.not_fetched", {});
            }
        }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, fetchNext));

    let size = 0;
    const lines = wanted.flatMap((path) => {
        const file = found.get(path);
        if (!file || size + file[2].length > MOST_CODE) return [];
        size += file[2].length;
        return [codeLine(file)];
    });
    // Written beside it and moved into place, so that a stop in between leaves the old one whole.
    folder().create({ intermediates: true, idempotent: true });
    const next = new File(folder(), "code.next");
    next.writeSync(lines.join("\n"));
    if (stored().exists) stored().delete();
    next.rename("code.jsonl");
    log.timing("web_code.kept", { files: lines.length, kb: Math.round(size / 1000) });
}

let keeping: Promise<void> | null = null;

/** Keeps the named files of the release that is out now, and drops all others. */
export function keepCode(paths: string[]): Promise<void> {
    keeping ??= keep(paths)
        .catch(() => log.warn("web_code.not_kept", {}))
        .finally(() => (keeping = null));
    return keeping;
}
