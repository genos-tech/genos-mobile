/**
 * Sharing the phone's screen in a call: the extension that iOS gives the screen to
 * (`modules/genos-screen`), and the group through whose folder it hands the pictures to the app. The
 * two `RTC…` names are those of the media library. An app group needs a paid Apple developer team, so
 * `app.config.ts` adds this to the builds that have notifications.
 */
const { withEntitlementsPlist, withInfoPlist } = require("expo/config-plugins");

const { APP_GROUPS, groupOf, withExtension } = require("./extension");

const ENDING = "screen";
/** Compiled into the extension. The app has those of `ios/` through the module's pod. */
const SOURCES = [
    "extension/ScreenHandler.swift",
    "extension/ScreenLine.swift",
    "extension/ScreenMessage.swift",
    "ios/ScreenSignals.swift",
];

const info = (config) => ({
    // The name in the system's window, over "Start Broadcast".
    displayName: config.name,
    entries: `    <key>RTCAppGroupIdentifier</key>
    <string>${groupOf(config)}</string>
    <key>NSExtension</key>
    <dict>
        <key>NSExtensionPointIdentifier</key>
        <string>com.apple.broadcast-services-upload</string>
        <key>NSExtensionPrincipalClass</key>
        <string>$(PRODUCT_MODULE_NAME).ScreenHandler</string>
        <key>RPBroadcastProcessMode</key>
        <string>RPBroadcastProcessModeSampleBuffer</string>
    </dict>`,
});

const withAppSettings = (config) => {
    const group = groupOf(config);
    config = withInfoPlist(config, (mod) => {
        mod.modResults.RTCAppGroupIdentifier = group;
        mod.modResults.RTCScreenSharingExtension = `${config.ios.bundleIdentifier}.${ENDING}`;
        return mod;
    });
    return withEntitlementsPlist(config, (mod) => {
        const groups = new Set(mod.modResults[APP_GROUPS] ?? []);
        mod.modResults[APP_GROUPS] = [...groups.add(group)];
        return mod;
    });
};

module.exports = (config) =>
    withExtension(withAppSettings(config), {
        name: "GenosScreenShare",
        ending: ENDING,
        from: "modules/genos-screen",
        sources: SOURCES,
        resources: {},
        info,
    });
