/** Files to and from a server, by the app's own native part in `modules/genos-transfer`. */
import { type NativeModule, requireOptionalNativeModule } from "expo";

import type { Downloader } from "@shared/files";

interface Answer {
    status: number;
    problem: string;
}

declare class TransferModule extends NativeModule<{
    progress: (event: { id: string; done: number }) => void;
}> {
    download(
        id: string,
        url: string,
        headers: Record<string, string>,
        to: string,
        most: number
    ): Promise<Answer>;
    cancel(id: string): void;
}

// Null where there is none: Android, for now.
const native = requireOptionalNativeModule<TransferModule>("GenosTransfer");

let count = 0;

export const download: Downloader = ({ url, headers, to, most, onProgress }) => {
    if (!native) {
        return { answer: Promise.resolve({ status: 0, problem: "missing" }), cancel: () => {} };
    }
    const id = String(++count);
    const listener = native.addListener("progress", (event) => {
        if (event.id === id) onProgress(event.done);
    });
    return {
        answer: native
            .download(id, url, headers, to, most)
            // Refused before it began, such as an address the system cannot read.
            .catch(() => ({ status: 0, problem: "refused" }))
            .finally(() => listener.remove()),
        cancel: () => native.cancel(id),
    };
};
