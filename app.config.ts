import type { ExpoConfig } from "expo/config";

import sounds from "./modules/genos-push/sounds.json";

/**
 * Two variants, so a local build never takes the App Store identifier.
 * `APP_VARIANT=production` is for releases only.
 */
const production = process.env.APP_VARIANT === "production";

// Switches that exist only so CI can check a simulator build. A release must not carry them.
const TEST_ONLY_SWITCHES = ["EXPO_PUBLIC_SIMULATOR_CHECK", "EXPO_PUBLIC_TEST_SESSION"];
for (const name of TEST_ONLY_SWITCHES) {
    if (production && process.env[name]) {
        throw new Error(`${name} is for test builds and must not be set for a release.`);
    }
}

// The app ignores an address it does not accept, so a release with one would work offline only.
// The same rule as `shared/url.ts`, for both servers or for neither.
const serverAddresses = {
    EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
    EXPO_PUBLIC_LIVE_URL: process.env.EXPO_PUBLIC_LIVE_URL,
};
const accepted = /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[A-Za-z0-9._/-]*)?$/;
const set = Object.entries(serverAddresses).filter(([, value]) => value);
if (production && set.length) {
    const wrong = set.find(([, value]) => !accepted.test(value!));
    if (wrong) throw new Error(`${wrong[0]} must be a plain https address for a release.`);
    if (set.length === 1) throw new Error("Set both server addresses, or neither.");
}

// The human check at sign-in is left out without a key. A key that is set must look like one.
const siteKey = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY;
if (siteKey && !/^[0-9A-Za-z_-]{10,64}$/.test(siteKey)) {
    throw new Error("EXPO_PUBLIC_TURNSTILE_SITE_KEY does not look like a site key.");
}

// The app's page in the store, for "Update Genos". The same rule as `src/platform/store-page.ts`.
const storePage = process.env.EXPO_PUBLIC_STORE_PAGE;
if (
    storePage &&
    !/^https:\/\/(apps\.apple\.com|testflight\.apple\.com|play\.google\.com)\/[\w./?=&-]+$/.test(
        storePage
    )
) {
    throw new Error("EXPO_PUBLIC_STORE_PAGE must be the app's page in its store.");
}

/** The website whose links open the app, and whose passkeys and saved passwords it may use. */
const site = "genosai.dev";

const id = production ? "dev.genosai.app" : "dev.genosai.app.dev";

// Notifications need a paid Apple developer team: a free personal team cannot sign them. So a local
// build has them only when asked for, and a release always. The link between the website and the app
// needs the paid team too, and so does the folder that the share extension and the one that sends the
// screen have in common with the app: they are in the same builds.
const push = production || process.env.APP_PUSH === "1";

/** What iOS shows when the app asks to use something. In the other languages under `locales`. */
const USES = {
    NSCameraUsageDescription: "To take a photo for a message, and to be seen in a huddle.",
    NSMicrophoneUsageDescription: "To be heard in a huddle.",
    NSPhotoLibraryUsageDescription: "To add photos you choose to a message.",
};

const config: ExpoConfig = {
    name: production ? "Genos" : "Genos Dev",
    slug: "genos-mobile",
    version: "1.0.0",
    scheme: production ? "genos" : "genos-dev",
    orientation: "portrait",
    userInterfaceStyle: "automatic",
    ios: {
        bundleIdentifier: id,
        // One higher for each build sent to Apple under the same version: the store takes a number once.
        buildNumber: "11",
        usesAppleSignIn: push,
        // A link of the website to a chat, task or note opens the app, and the app may use the
        // passkeys and saved passwords of the website. Which pages, and that this app may, the
        // website says, in `/.well-known/apple-app-site-association` (genos-frontend).
        ...(push ? { associatedDomains: [`applinks:${site}`, `webcredentials:${site}`] } : {}),
        // The Genos mark alone, edge to edge: on white, and on the system's own dark background.
        icon: { light: "./assets/app-icon.png", dark: "./assets/app-icon-dark.png" },
        // iPad can be added later; Apple does not allow taking it away again.
        supportsTablet: false,
        // HTTPS only. A test build may also reach a development server on the local network.
        infoPlist: {
            // Lets the web app's worker run in a web view, which serves the kept code (MIP-3847).
            // With it, every web view of the app must set `limitsNavigationsToAppBoundDomains`
            // (`__tests__/web-views.test.ts`): it stays on genosai.dev or pages of the app's own.
            WKAppBoundDomains: [site],
            // A huddle goes on while the phone is locked or another app is in front (MIP-4003).
            // Needs no entitlement, so a free team can sign it.
            UIBackgroundModes: ["audio"],
            // Only exempt encryption (standard protocols and the person's own data). The store asks at
            // each upload unless the app says it; the lawyer agreed (MIP-3785).
            ITSAppUsesNonExemptEncryption: false,
            // Read by `modules/genos-passkey`: without it the app has no passkey button.
            ...(push ? { GenosPasskeySite: site } : {}),
            NSAppTransportSecurity: {
                NSAllowsArbitraryLoads: false,
                NSAllowsLocalNetworking: !production,
            },
        },
    },
    locales: {
        ja: {
            ios: {
                NSCameraUsageDescription:
                    "メッセージに添付する写真の撮影と、ハドルで映像を届けるために使用します。",
                NSMicrophoneUsageDescription: "ハドルで声を届けるために使用します。",
                NSPhotoLibraryUsageDescription:
                    "選択した写真をメッセージに添付するために使用します。",
            },
        },
        es: {
            ios: {
                NSCameraUsageDescription:
                    "Para hacer una foto para un mensaje y para que te vean en un huddle.",
                NSMicrophoneUsageDescription: "Para que te oigan en un huddle.",
                NSPhotoLibraryUsageDescription: "Para añadir a un mensaje las fotos que elijas.",
            },
        },
        fr: {
            ios: {
                NSCameraUsageDescription:
                    "Pour prendre une photo à joindre à un message et pour être vu dans un huddle.",
                NSMicrophoneUsageDescription: "Pour être entendu dans un huddle.",
                NSPhotoLibraryUsageDescription:
                    "Pour ajouter à un message les photos que vous choisissez.",
            },
        },
        "zh-Hans": {
            ios: {
                NSCameraUsageDescription:
                    "用于拍摄要添加到消息中的照片，以及在抱团通话中让他人看到您。",
                NSMicrophoneUsageDescription: "用于在抱团通话中让他人听到您。",
                NSPhotoLibraryUsageDescription: "用于将您选择的照片添加到消息中。",
            },
        },
        hi: {
            ios: {
                NSCameraUsageDescription: "संदेश के लिए फ़ोटो लेने और हडल में दिखाई देने के लिए।",
                NSMicrophoneUsageDescription: "हडल में सुनाई देने के लिए।",
                NSPhotoLibraryUsageDescription: "आपकी चुनी हुई फ़ोटो संदेश में जोड़ने के लिए।",
            },
        },
        ar: {
            ios: {
                NSCameraUsageDescription:
                    "لالتقاط صورة لرسالة، ولكي يراك الآخرون في مكالمة الهدل.",
                NSMicrophoneUsageDescription: "لكي يسمعك الآخرون في مكالمة الهدل.",
                NSPhotoLibraryUsageDescription: "لإضافة الصور التي تختارها إلى رسالة.",
            },
        },
    },
    android: {
        package: id,
        // One higher for each bundle sent to Google Play: the store takes a number once.
        versionCode: 1,
        // The address the browser comes back to after Google or GitHub (`APP_REDIRECT_URI`).
        intentFilters: [
            {
                action: "VIEW",
                data: [{ scheme: "dev.genosai.app" }],
                category: ["BROWSABLE", "DEFAULT"],
            },
        ],
        // Android copies app data to the person's Google account unless the app says no.
        allowBackup: false,
        // The Genos mark inside the circle or square that the phone's maker chooses.
        adaptiveIcon: {
            foregroundImage: "./assets/android-icon.png",
            backgroundColor: "#ffffff",
        },
        // Asked by libraries for things the app does not do. Files come from the system's picker.
        blockedPermissions: [
            "android.permission.SYSTEM_ALERT_WINDOW",
            "android.permission.FOREGROUND_SERVICE",
            "android.permission.USE_BIOMETRIC",
            "android.permission.USE_FINGERPRINT",
            "android.permission.READ_EXTERNAL_STORAGE",
            "android.permission.WRITE_EXTERNAL_STORAGE",
        ],
    },
    plugins: [
        "expo-router",
        // No Face ID prompt: the app does not ask for biometrics.
        ["expo-secure-store", { faceIDPermission: false }],
        // The database on the device is encrypted.
        ["expo-sqlite", { useSQLCipher: true }],
        // The calls of a chat (LiveKit). Before the picker: the one
        // named last works first, and the picker takes the microphone's text out.
        "@livekit/react-native-expo-plugin",
        [
            "@config-plugins/react-native-webrtc",
            {
                cameraPermission: USES.NSCameraUsageDescription,
                microphonePermission: USES.NSMicrophoneUsageDescription,
            },
        ],
        [
            "expo-image-picker",
            {
                cameraPermission: USES.NSCameraUsageDescription,
                // Never asked: the system's picker gives only what was picked. Apple wants the
                // text in every app that has the picker.
                photosPermission: USES.NSPhotoLibraryUsageDescription,
                // Not `false`: on Android that takes the microphone away from the huddles too.
                microphonePermission: USES.NSMicrophoneUsageDescription,
            },
        ],
        [
            "expo-localization",
            {
                supportsRTL: true,
                supportedLocales: ["en", "ja", "es", "fr", "zh-Hans", "hi", "ar"],
            },
        ],
        [
            "expo-splash-screen",
            { backgroundColor: "#ffffff", dark: { backgroundColor: "#0d0b11" } },
        ],
        // Named also without push: left out, it would still be applied, with the Apple push
        // entitlement in every build.
        // The Genos sounds go into the app, where iOS finds a notification's sound by name.
        [
            "./plugins/with-sounds",
            {
                enableRemoteNotifications: push,
                sounds: sounds.sounds.map(({ id }) => `./assets/sounds/${id}.wav`),
            },
        ],
        ...(push
            ? [
                  "./plugins/with-push",
                  "./plugins/with-ring",
                  "./plugins/with-share",
                  "./plugins/with-screen",
              ]
            : []),
        // Sign in with Apple needs a paid team too, so it is in the builds that have push. The
        // package's own plugin would otherwise put its entitlement into every build.
        ...(push ? [] : ["./plugins/without-apple-sign-in"]),
        "expo-apple-authentication",
        "./plugins/with-android",
    ],
};

export default config;
