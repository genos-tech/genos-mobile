/**
 * Apple's notifications on this phone: the system's permission and address, and the key our
 * notification extension opens them with (`modules/genos-push`).
 */
import { requireOptionalNativeModule } from "expo";
import * as Application from "expo-application";
import * as Notifications from "expo-notifications";
import { IosAuthorizationStatus } from "expo-notifications";
import { Platform } from "react-native";

import { forgetKeptFaces } from "./push-faces";

interface Native {
    isBuilt(): boolean;
    key(): Promise<string | null>;
    removeKey(): Promise<boolean>;
}

const native = Platform.OS === "ios" ? requireOptionalNativeModule<Native>("GenosPush") : null;

/** Whether this build was made with notifications (`app.config.ts`). */
export const pushBuilt = native?.isBuilt() === true;

/** A tapped notification started the app or brought it back, and is not followed yet. */
export const tapWaits = (): boolean =>
    pushBuilt && Notifications.getLastNotificationResponse() !== null;

export type Permission = "granted" | "denied" | "undetermined";

export interface Address {
    token: string;
    environment: "production" | "sandbox";
    bundleId: string;
}

export interface Phone {
    permission(): Promise<Permission>;
    /** The system's own question. Asked once; later it answers with what was chosen. */
    ask(): Promise<Permission>;
    address(): Promise<Address>;
    key(): Promise<string>;
    /** Nothing more arrives, nothing delivered stays, and no notification can be opened. */
    forget(): Promise<void>;
    setBadge(count: number): Promise<void>;
}

function read(answer: Notifications.NotificationPermissionsStatus): Permission {
    const allowed = answer.ios?.status;
    if (answer.granted || allowed === IosAuthorizationStatus.PROVISIONAL) {
        return "granted";
    }
    return answer.status === "undetermined" ? "undetermined" : "denied";
}

export const phone: Phone = {
    permission: async () => read(await Notifications.getPermissionsAsync()),
    ask: async () =>
        read(
            await Notifications.requestPermissionsAsync({
                ios: { allowAlert: true, allowBadge: true, allowSound: true },
            })
        ),
    async address() {
        const { data } = await Notifications.getDevicePushTokenAsync();
        // A build signed for development registers with Apple's sandbox.
        const signed = await Application.getIosPushNotificationServiceEnvironmentAsync();
        return {
            token: String(data),
            environment: signed === "development" ? "sandbox" : "production",
            bundleId: Application.applicationId ?? "",
        };
    },
    async key() {
        const key = await native?.key();
        if (!key) throw new Error("no key");
        return key;
    },
    async forget() {
        if (!pushBuilt) return;
        // The key first: without it nothing that still arrives shows a word of a message.
        const removed = await native!.removeKey();
        forgetKeptFaces();
        await Promise.allSettled([
            Notifications.unregisterForNotificationsAsync(),
            Notifications.dismissAllNotificationsAsync(),
            Notifications.setBadgeCountAsync(0),
        ]);
        if (!removed) throw new Error("the key could not be removed");
    },
    async setBadge(count) {
        await Notifications.setBadgeCountAsync(count);
    },
};
