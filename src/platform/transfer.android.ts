/**
 * Files to and from a server on Android. The iPhone has a native part of its own
 * (`modules/genos-transfer`); here Expo's file library does it, in pieces, so a file's size does
 * not matter for memory. Nothing is kept out of a backup: the app allows none.
 */
import { Directory, File, Paths, UploadType } from "expo-file-system";
import { fetch } from "expo/fetch";

import type { Downloader } from "@shared/files";
import type { Uploader } from "@shared/outgoing";

/** Progress is told in bytes, as on the iPhone, and not more often than a bar can show. */
const EVERY_MS = 100;

let count = 0;

export const keepOutOfBackup = (_folder: string) => {};

export const download: Downloader = ({ url, headers, to, most, spare, onProgress }) => {
    const stop = new AbortController();
    let cancelled = false;
    const run = async () => {
        // Nothing here says whether the connection costs money, so what nobody waits for is left.
        if (spare) return { status: 0, problem: "network" };
        // A redirect would take the session to another address.
        const response = await fetch(url, { headers, signal: stop.signal, redirect: "error" });
        const { status } = response;
        const variant = response.headers.get("X-Media-Variant") ?? "";
        if (status < 200 || status >= 300) {
            stop.abort();
            return { status, problem: "" };
        }
        if (Number(response.headers.get("Content-Length")) > most) {
            stop.abort();
            return { status, problem: "too-large" };
        }
        const file = new File(to);
        file.create({ overwrite: true });
        const handle = file.open();
        let done = 0;
        let told = 0;
        try {
            const reader = response.body!.getReader();
            for (;;) {
                const { value, done: ended } = await reader.read();
                if (ended) break;
                done += value.length;
                if (done > most) {
                    stop.abort();
                    return { status, problem: "too-large" };
                }
                handle.writeBytes(value);
                if (Date.now() - told >= EVERY_MS) {
                    told = Date.now();
                    onProgress(done);
                }
            }
        } finally {
            handle.close();
        }
        return { status, problem: "", variant };
    };
    return {
        answer: run().catch(() => ({ status: 0, problem: cancelled ? "cancelled" : "network" })),
        cancel: () => {
            cancelled = true;
            stop.abort();
        },
    };
};

export const upload: Uploader = ({
    url,
    headers,
    from,
    name,
    mime,
    field = "file",
    fields,
    onProgress,
}) => {
    let cancelled = false;
    let task: ReturnType<File["createUploadTask"]> | null = null;
    const run = async () => {
        // The server takes the name of the file on the device, so it must be the one to send.
        const own = new Directory(Paths.cache, "sending", String(++count));
        try {
            own.create({ intermediates: true, idempotent: true });
            const source = new File(own, name);
            new File(from).copySync(source);
            if (cancelled) return { status: 0, problem: "cancelled", body: "" };
            task = source.createUploadTask(url, {
                headers,
                uploadType: UploadType.MULTIPART,
                fieldName: field,
                mimeType: mime,
                parameters: fields,
                onProgress: ({ bytesSent }) => onProgress(bytesSent),
            });
            const { status, body } = await task.uploadAsync();
            return { status, problem: "", body };
        } finally {
            if (own.exists) own.delete();
        }
    };
    return {
        answer: run().catch(() => ({
            status: 0,
            problem: cancelled ? "cancelled" : "network",
            body: "",
        })),
        cancel: () => {
            cancelled = true;
            task?.cancel();
        },
    };
};
