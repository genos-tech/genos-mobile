/** A number of this installation. The server knows a phone by it: its notifications, its calls. */
import * as Crypto from "expo-crypto";

import { keyStore } from "./key-store";

const DEVICE_ID = "genosDeviceId";

async function readDeviceId(): Promise<string> {
    const kept = await keyStore.get(DEVICE_ID);
    if (kept) return kept;
    const made = Crypto.randomUUID();
    await keyStore.set(DEVICE_ID, made);
    return made;
}

let readId: Promise<string> | null = null;

export function deviceId(): Promise<string> {
    // Read once: two that ask at the same time must not make two.
    readId ??= readDeviceId().catch((error: unknown) => {
        readId = null;
        throw error;
    });
    return readId;
}
