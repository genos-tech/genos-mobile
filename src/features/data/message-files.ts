/** The pictures and files of messages: where this build gets them, and where it keeps them. */
import * as Crypto from "expo-crypto";

import { api, session } from "@/features/session/session";
import { messageFiles } from "@/platform/file-folder";
import { servers } from "@/platform/servers";
import { deleteOutgoingFiles, outgoingFiles } from "@/platform/outgoing-folder";
import { discardAll, pickedInUse } from "@/platform/pick";
import type { TeamPlace } from "@/platform/team-place";
import { download, upload } from "@/platform/transfer";
import { captureFiles, type CaptureStore } from "@shared/capture";
import { createFiles, type Files } from "@shared/files";
import { createOutgoing, type OutgoingOptions } from "@shared/outgoing";

const keyOf = (url: string) =>
    Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, url, {
        encoding: Crypto.CryptoEncoding.HEX,
    });

export async function openMessageFiles(onError: (error: unknown) => void): Promise<Files> {
    const options = {
        base: servers.api,
        token: (refused?: { refused?: string }) => session.accessToken(refused),
        download,
        folder: messageFiles,
        keyOf,
        onError,
    };
    // Kept out of a release: `app.config.ts` refuses the switch there.
    if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && !servers.api) {
        const { TEST_FILES } = await import("./test-files");
        return createFiles({ ...options, ...TEST_FILES });
    }
    return createFiles(options);
}

export function openOutgoing(
    store: OutgoingOptions["store"] & Pick<CaptureStore, "captureDraft" | "captured">,
    files: Files,
    place: TeamPlace,
    /** Another team is open, where something may be being picked right now. */
    unseen: boolean,
    onError: (error: unknown) => void
) {
    // The app was closed while something was being picked: no message has it, and none will.
    try {
        if (!unseen && !pickedInUse()) discardAll();
    } catch (error) {
        onError(error);
    }
    return createOutgoing({
        base: servers.api,
        token: (refused) => session.accessToken(refused),
        upload,
        folder: outgoingFiles(place),
        store,
        newId: () => Crypto.randomUUID(),
        held: () => captureFiles(store),
        async limitMb() {
            const plan = await api?.get<{ upload_max_mb?: unknown }>("/api/v2/agent/features/");
            return typeof plan?.upload_max_mb === "number" ? plan.upload_max_mb : null;
        },
        // Shown from here when the message is there: it is not fetched again.
        onUploaded: (url, uri, name) => void files.keep(url, name, uri).catch(onError),
        onError,
    });
}

/** Of every team. */
export function deleteMessageFiles(): void {
    try {
        messageFiles.clear();
    } finally {
        try {
            deleteOutgoingFiles();
        } finally {
            discardAll();
        }
    }
}
