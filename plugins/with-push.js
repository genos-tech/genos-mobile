/**
 * What a build with notifications needs besides `expo-notifications`: the group the app shares its
 * key in, and the notification service extension that opens a notification before iOS shows it
 * (`modules/genos-push`). `app.config.ts` adds this only to a build that can be signed for push.
 */
const fs = require("node:fs");
const path = require("node:path");
const {
    IOSConfig,
    withDangerousMod,
    withEntitlementsPlist,
    withInfoPlist,
    withXcodeProject,
} = require("expo/config-plugins");

const NAME = "GenosNotifications";
/** Compiled into the extension. The app has those of `ios/` through the module's pod. */
const SOURCES = [
    "extension/NotificationService.swift",
    "ios/PushSeal.swift",
    "ios/PushKey.swift",
    "ios/PushPictures.swift",
    "ios/PushRemoval.swift",
    "ios/PushLook.swift",
];
/** The AI apps' marks, which lie in the extension: `assets/ai-apps/<name>.png`. */
const MARKS = ["claude", "chatgpt"];
const markFile = (name) => `mark-${name}.png`;
/** Without it a notification cannot look like a message, with a picture of who wrote it. */
const COMMUNICATION = "com.apple.developer.usernotifications.communication";
const INTENT = "INSendMessageIntent";
const APP_GROUPS = "com.apple.security.application-groups";
const MINIMUM_IOS = "16.4";

const groupOf = (config) => `group.${config.ios.bundleIdentifier}`;

const plist = (entries) =>
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
${entries}
</plist>
`;

const infoPlist = (config) =>
    plist(`<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>$(DEVELOPMENT_LANGUAGE)</string>
    <key>CFBundleDisplayName</key>
    <string>Genos</string>
    <key>CFBundleExecutable</key>
    <string>$(EXECUTABLE_NAME)</string>
    <key>CFBundleIdentifier</key>
    <string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleName</key>
    <string>$(PRODUCT_NAME)</string>
    <key>CFBundlePackageType</key>
    <string>$(PRODUCT_BUNDLE_PACKAGE_TYPE)</string>
    <key>CFBundleShortVersionString</key>
    <string>${config.version}</string>
    <key>CFBundleVersion</key>
    <string>${config.ios.buildNumber ?? "1"}</string>
    <key>GenosPushGroup</key>
    <string>${groupOf(config)}</string>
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
    </dict>
</dict>`);

const entitlements = (config) =>
    plist(`<dict>
    <key>${APP_GROUPS}</key>
    <array>
        <string>${groupOf(config)}</string>
    </array>
</dict>`);

const withAppSettings = (config) => {
    const group = groupOf(config);
    config = withInfoPlist(config, (mod) => {
        mod.modResults.GenosPushGroup = group;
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

const withExtensionFiles = (config) =>
    withDangerousMod(config, [
        "ios",
        (mod) => {
            const from = path.join(mod.modRequest.projectRoot, "modules/genos-push");
            const to = path.join(mod.modRequest.platformProjectRoot, NAME);
            fs.mkdirSync(to, { recursive: true });
            for (const source of SOURCES) {
                fs.copyFileSync(path.join(from, source), path.join(to, path.basename(source)));
            }
            for (const name of MARKS) {
                fs.copyFileSync(
                    path.join(mod.modRequest.projectRoot, `assets/ai-apps/${name}.png`),
                    path.join(to, markFile(name))
                );
            }
            fs.writeFileSync(path.join(to, "Info.plist"), infoPlist(mod));
            fs.writeFileSync(path.join(to, `${NAME}.entitlements`), entitlements(mod));
            return mod;
        },
    ]);

/** Adds the extension's target to the Xcode project, inside the app. */
function addTarget(project, bundleId) {
    // The library keeps the name in quotes.
    if (project.pbxTargetByName(`"${NAME}"`)) return;
    // A new project has no such sections, and `addTarget` then leaves the dependency out.
    const objects = project.hash.project.objects;
    objects.PBXTargetDependency ??= {};
    objects.PBXContainerItemProxy ??= {};

    const target = project.addTarget(NAME, "app_extension", NAME, bundleId);
    const files = SOURCES.map((source) => path.basename(source));
    const marks = MARKS.map(markFile);
    project.addBuildPhase(files, "PBXSourcesBuildPhase", "Sources", target.uuid);
    project.addBuildPhase([], "PBXFrameworksBuildPhase", "Frameworks", target.uuid);
    project.addBuildPhase(marks, "PBXResourcesBuildPhase", "Resources", target.uuid);
    const group = project.addPbxGroup(
        [...files, ...marks, "Info.plist", `${NAME}.entitlements`],
        NAME,
        NAME
    );
    project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);

    const settings = {
        CODE_SIGN_ENTITLEMENTS: `${NAME}/${NAME}.entitlements`,
        CODE_SIGN_STYLE: "Automatic",
        GENERATE_INFOPLIST_FILE: "NO",
        INFOPLIST_FILE: `${NAME}/Info.plist`,
        IPHONEOS_DEPLOYMENT_TARGET: MINIMUM_IOS,
        PRODUCT_BUNDLE_IDENTIFIER: `"${bundleId}"`,
        SKIP_INSTALL: "YES",
        SWIFT_VERSION: "5.0",
        TARGETED_DEVICE_FAMILY: "1",
    };
    for (const [, configuration] of IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
        project,
        target.pbxNativeTarget.buildConfigurationList
    )) {
        Object.assign(configuration.buildSettings, settings);
    }
}

const withExtensionTarget = (config) =>
    withXcodeProject(config, (mod) => {
        addTarget(mod.modResults, `${mod.ios.bundleIdentifier}.notifications`);
        return mod;
    });

module.exports = (config) => withExtensionTarget(withExtensionFiles(withAppSettings(config)));
