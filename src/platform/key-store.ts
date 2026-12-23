import * as SecureStore from "expo-secure-store";
import { Platform, Settings } from "react-native";

import type { SecretStore } from "@shared/session";

/**
 * The device's key store (the iOS keychain). Items stay on this device: they are not part of a
 * backup that moves to another phone. "After first unlock" lets the app read them when it is
 * woken in the background.
 */
const OPTIONS: SecureStore.SecureStoreOptions = {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export const keyStore: SecretStore = {
    get: (key) => SecureStore.getItemAsync(key, OPTIONS),
    set: (key, value) => SecureStore.setItemAsync(key, value, OPTIONS),
    delete: (key) => SecureStore.deleteItemAsync(key, OPTIONS),
};

const INSTALLED = "genosInstalled";

/**
 * iOS keeps keychain items when an app is deleted. A mark in the app's own preferences, which
 * are deleted with it, tells a fresh install from a restart.
 */
export const installMark = {
    // Android removes the app's keys with the app, and has no `Settings`.
    isFreshInstall: () => Platform.OS === "ios" && !Settings.get(INSTALLED),
    set: () => Settings.set({ [INSTALLED]: true }),
};
