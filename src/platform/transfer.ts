/** Files to and from a server, by the app's own native part in `modules/genos-transfer`. */
import { type NativeModule, requireOptionalNativeModule } from "expo";

import type { Downloader } from "@shared/files";
import type { Uploader } from "@shared/outgoing";

interface Answer {
    status: number;
    problem: string;
    body: string;
    /** The server's `X-Media-Variant` for a download, or empty. */
    variant?: string;
}

declare class TransferModule extends NativeModule<{
    progress: (event: { id: string; done: number }) => void;
}> {
    download(
        id: string,
        url: string,
        headers: Record<string, string>,
        to: string,
        most: number,
        spare: boolean
    ): Promise<Answer>;
    upload(
        id: string,
        url: string,
        headers: Record<string, string>,
        from: string,
        form: string,
        name: string,
        mime: string
    ): Promise<Answer>;
    cancel(id: string): void;
    keepOutOfBackup(folder: string): void;
}

// Null where there is none: Android, for now.
const native = requireOptionalNativeModule<TransferModule>("GenosTransfer");

let count = 0;

function transfer(
    onProgress: (done: number) => void,
    start: (native: TransferModule, id: string) => Promise<Answer>
) {
    if (!native) {
        const answer = Promise.resolve({ status: 0, problem: "none", body: "" });
        return { answer, cancel: () => {} };
    }
    const id = String(++count);
    const listener = native.addListener("progress", (event) => {
        if (event.id === id) onProgress(event.done);
    });
    return {
        answer: start(native, id)
            // Refused before it began, such as an address the system cannot read.
            .catch(() => ({ status: 0, problem: "refused", body: "" }))
            .finally(() => listener.remove()),
        cancel: () => native.cancel(id),
    };
}

export const download: Downloader = ({ url, headers, to, most, spare = false, onProgress }) =>
    transfer(onProgress, (part, id) => part.download(id, url, headers, to, most, spare));

export const upload: Uploader = ({ url, headers, from, name, mime, onProgress }) =>
    transfer(onProgress, (part, id) =>
        part.upload(id, url, headers, from, `${from.replace(/[^/]*$/, "")}form`, name, mime)
    );

export const keepOutOfBackup = (folder: string) => native?.keepOutOfBackup(folder);
