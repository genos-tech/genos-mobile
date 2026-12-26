/**
 * What of the emoji is fetched before a screen wants it. The built-in picture emoji come as one
 * file of small still pictures, the same for everyone: it is fetched once, and again when the
 * server says it changed. The team's own are few and are fetched one after another.
 */
import type { TeamEmoji } from "./emoji";
import { type Downloader, sourceOf } from "./files";

declare const setTimeout: (handler: () => void, ms: number) => number;

export interface PictureFolder {
    /** What `keep` wrote last, or null. */
    index(): Promise<string | null>;
    /** Where a picture of a version is. */
    uri(version: string, name: string): string;
    has(uri: string): boolean;
    /** A place to save what is on its way. */
    begin(): string;
    read(uri: string): Promise<string>;
    /** An empty place for the pictures of a version. */
    start(version: string): void;
    write(version: string, name: string, base64: string): void;
    /** This version is the one kept from now on. Everything else goes. */
    keep(version: string, index: string): void;
}

export interface PicturesOptions {
    /** The API, or null in a build with no servers. */
    base: string | null;
    token: (options?: { refused?: string }) => Promise<string | null>;
    download: Downloader;
    folder: PictureFolder;
    /** Fetches one of the team's own, as a picture of a message is fetched. */
    load: (url: string, name: string) => Promise<unknown>;
    onError?: (error: unknown) => void;
}

const PATH = "/api/v2/team-emoji/default-pictures/";
/** Several times what the file is now. */
const MOST = 20 * 1024 * 1024;
/** Written between two turns of the app, so a touch does not wait for all of them. */
const AT_A_TIME = 50;
const VERSION = /^[0-9a-f]{8,64}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export function createEmojiPictures(options: PicturesOptions) {
    const { base, token, download, folder, load, onError = () => {} } = options;
    /** By where the picture is under /media/ of our server. */
    let kept = new Map<string, string>();
    let version: string | null = null;
    let fetching = false;
    let stopped = false;
    let transfer: ReturnType<Downloader> | null = null;
    const listeners = new Set<() => void>();

    /** Names on the device are ours; what the server sends only says which picture is which. */
    function show(of: string, files: [string, string][]) {
        version = of;
        kept = new Map(files.map(([path, name]) => [path, folder.uri(of, name)]));
        listeners.forEach((listener) => listener());
    }

    async function fetched(): Promise<{ version?: unknown; pictures?: unknown } | null> {
        let access = await token();
        for (let attempt = 0; access && !stopped; attempt += 1) {
            const to = folder.begin();
            transfer = download({
                url: base + PATH,
                headers: { Authorization: `Bearer ${access}` },
                to,
                most: MOST,
                onProgress: () => {},
            });
            const { status, problem } = await transfer.answer;
            if (status === 401 && attempt === 0) {
                access = await token({ refused: access });
                continue;
            }
            if (problem || status < 200 || status >= 300) return null;
            return JSON.parse(await folder.read(to));
        }
        return null;
    }

    async function fetchAll(): Promise<void> {
        const answer = await fetched();
        const of = answer?.version;
        const pictures = answer?.pictures;
        if (stopped || typeof of !== "string" || !VERSION.test(of) || of === version) return;
        if (!pictures || typeof pictures !== "object") return;
        folder.start(of);
        const files: [string, string][] = [];
        for (const [path, data] of Object.entries(pictures)) {
            if (typeof data !== "string" || !BASE64.test(data)) continue;
            const name = `${files.length}.webp`;
            folder.write(of, name, data);
            files.push([path, name]);
            if (files.length % AT_A_TIME === 0) {
                await new Promise<void>((done) => setTimeout(done, 0));
                if (stopped) return;
            }
        }
        folder.keep(of, JSON.stringify({ version: of, files }));
        show(of, files);
    }

    return {
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },

        /** Whether the built-in pictures are on the device. */
        ready: () => kept.size > 0,

        /** The small picture of an address, or null when it is not one of them. */
        find(url: string): string | null {
            const source = sourceOf(url, base);
            if (!source?.own) return null;
            const path = source.url.slice(source.url.indexOf("/media/") + "/media/".length);
            // `sourceOf` has read it once already, so this cannot fail.
            return kept.get(decodeURIComponent(path)) ?? null;
        },

        /** What is on the device. */
        async open() {
            try {
                const index = JSON.parse((await folder.index()) ?? "null") as {
                    version: string;
                    files: [string, string][];
                } | null;
                if (!index?.files.length || !VERSION.test(index.version)) return;
                // The system may have emptied the folder.
                if (!folder.has(folder.uri(index.version, index.files[0]![1]))) return;
                show(index.version, index.files);
            } catch (error) {
                onError(error);
            }
        },

        /**
         * The team's catalog was read. `latest` is the version of the built-in pictures, or
         * null from a server that has none. Without an answer the old ones stay.
         */
        async catalog(team: TeamEmoji[], latest: string | null) {
            try {
                if (base && latest && latest !== version && !fetching && !stopped) {
                    fetching = true;
                    try {
                        await fetchAll();
                    } finally {
                        fetching = false;
                    }
                }
            } catch (error) {
                onError(error);
            }
            for (const { name, url, builtIn } of team) {
                if (stopped) return;
                if (!builtIn) await load(url, `${name}.png`).catch(onError);
            }
        },

        /** At sign-out and when the app's data stops. What is kept stays. */
        stop() {
            stopped = true;
            transfer?.cancel();
        },
    };
}

export type EmojiPictures = ReturnType<typeof createEmojiPictures>;
