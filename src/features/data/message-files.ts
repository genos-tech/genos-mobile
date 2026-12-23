/** The pictures and files of messages: where this build gets them, and where it keeps them. */
import * as Crypto from "expo-crypto";

import { session } from "@/features/session/session";
import { messageFiles } from "@/platform/file-folder";
import { servers } from "@/platform/servers";
import { download } from "@/platform/transfer";
import { createFiles, type Files } from "@shared/files";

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

export const deleteMessageFiles = () => messageFiles.clear();
