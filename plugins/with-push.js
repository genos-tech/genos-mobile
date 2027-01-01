/**
 * What a build with notifications needs besides `expo-notifications`: the group the app shares its
 * key in, and the notification service extension that opens a notification before iOS shows it
 * (`modules/genos-push`). `app.config.ts` adds this only to a build that can be signed for push.
 */
const { withEntitlementsPlist, withInfoPlist } = require("expo/config-plugins");

const sounds = require("../modules/genos-push/sounds.json");
const { APP_GROUPS, groupOf, withExtension } = require("./extension");

/** Compiled into the extension. The app has those of `ios/` through the module's pod. */
const SOURCES = [
    "extension/NotificationService.swift",
    "ios/PushSeal.swift",
    "ios/PushKey.swift",
    "ios/PushPictures.swift",
    "ios/PushRemoval.swift",
    "ios/PushLook.swift",
    "ios/PushSound.swift",
];
/** The AI apps' marks, which lie in the extension. */
const MARKS = {
    "mark-claude.png": "assets/ai-apps/claude.png",
    "mark-chatgpt.png": "assets/ai-apps/chatgpt.png",
    "mark-cursor.png": "assets/ai-apps/cursor.png",
    "mark-windsurf.png": "assets/ai-apps/windsurf.png",
};
/** Without it a notification cannot look like a message, with a picture of who wrote it. */
const COMMUNICATION = "com.apple.developer.usernotifications.communication";
const INTENT = "INSendMessageIntent";

const info = (config) => ({
    displayName: "Genos",
    entries: `    <key>GenosPushGroup</key>
    <string>${groupOf(config)}</string>
    <key>GenosSoundDefault</key>
    <string>${sounds.default}</string>
    <key>NSUserActivityTypes</key>
    <array>
        <string>${INTENT}</string>
    </array>
    <key>NSExtension</key>
    <dict>
        <key>NSExtensionPointIdentifier</key>
        <string>com.apple.usernotifications.service</string>
        <key>NSExtensionPrincipalClass</key>
        <string>$(PRODUCT_MODULE_NAME).NotificationService</string>
    </dict>`,
});

const withAppSettings = (config) => {
    const group = groupOf(config);
    config = withInfoPlist(config, (mod) => {
        mod.modResults.GenosPushGroup = group;
        mod.modResults.GenosSoundDefault = sounds.default;
        const types = new Set(mod.modResults.NSUserActivityTypes ?? []);
        mod.modResults.NSUserActivityTypes = [...types.add(INTENT)];
        return mod;
    });
    return withEntitlementsPlist(config, (mod) => {
        const groups = new Set(mod.modResults[APP_GROUPS] ?? []);
        mod.modResults[APP_GROUPS] = [...groups.add(group)];
        // The app only: Apple refuses a provisioning profile that asks it for the extension.
        mod.modResults[COMMUNICATION] = true;
        return mod;
    });
};

module.exports = (config) =>
    withExtension(withAppSettings(config), {
        name: "GenosNotifications",
        ending: "notifications",
        from: "modules/genos-push",
        sources: SOURCES,
        resources: MARKS,
        info,
    });
