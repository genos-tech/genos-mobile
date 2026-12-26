/**
 * "Genos" in the share sheet of other apps: the share extension (`modules/genos-share`), and the
 * group in whose folder it leaves for the app what was shared. An app group needs a paid Apple
 * developer team, so `app.config.ts` adds this to the builds that have notifications.
 */
const { withEntitlementsPlist, withInfoPlist } = require("expo/config-plugins");

const { APP_GROUPS, groupOf, withExtension } = require("./extension");

/** Compiled into the extension. The app has those of `ios/` through the module's pod. */
const SOURCES = [
    "extension/ShareViewController.swift",
    "extension/SharedParts.swift",
    "ios/ShareInbox.swift",
];
/** As many as one message takes (`shared/outgoing.ts`). */
const MOST_FILES = 10;

/** What it is offered for: words, the address of a page, pictures, films and other files. */
const info = (config) => ({
    // The name under its icon in the share sheet.
    displayName: config.name,
    entries: `    <key>GenosShareGroup</key>
    <string>${groupOf(config)}</string>
    <key>GenosShareOpens</key>
    <string>${config.scheme}://share</string>
    <key>NSExtension</key>
    <dict>
        <key>NSExtensionAttributes</key>
        <dict>
            <key>NSExtensionActivationRule</key>
            <dict>
                <key>NSExtensionActivationSupportsText</key>
                <true/>
                <key>NSExtensionActivationSupportsWebURLWithMaxCount</key>
                <integer>1</integer>
                <key>NSExtensionActivationSupportsImageWithMaxCount</key>
                <integer>${MOST_FILES}</integer>
                <key>NSExtensionActivationSupportsMovieWithMaxCount</key>
                <integer>${MOST_FILES}</integer>
                <key>NSExtensionActivationSupportsFileWithMaxCount</key>
                <integer>${MOST_FILES}</integer>
            </dict>
        </dict>
        <key>NSExtensionPointIdentifier</key>
        <string>com.apple.share-services</string>
        <key>NSExtensionPrincipalClass</key>
        <string>$(PRODUCT_MODULE_NAME).ShareViewController</string>
    </dict>`,
});

const withAppSettings = (config) => {
    const group = groupOf(config);
    config = withInfoPlist(config, (mod) => {
        mod.modResults.GenosShareGroup = group;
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
        name: "GenosShare",
        ending: "share",
        from: "modules/genos-share",
        sources: SOURCES,
        resources: {},
        info,
    });
