/**
 * Puts an app extension into the Xcode project: its folder with the sources, an Info.plist and its
 * entitlements, and its target inside the app. It is signed as the app is, and shares the app's
 * group.
 */
const fs = require("node:fs");
const path = require("node:path");
const { IOSConfig, withDangerousMod, withXcodeProject } = require("expo/config-plugins");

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

const infoPlist = (config, own) =>
    plist(`<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>$(DEVELOPMENT_LANGUAGE)</string>
    <key>CFBundleDisplayName</key>
    <string>${own.displayName}</string>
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
${own.entries}
</dict>`);

const entitlements = (config) =>
    plist(`<dict>
    <key>${APP_GROUPS}</key>
    <array>
        <string>${groupOf(config)}</string>
    </array>
</dict>`);

const withFiles = (config, { name, from, sources, resources, info }) =>
    withDangerousMod(config, [
        "ios",
        (mod) => {
            const root = mod.modRequest.projectRoot;
            const to = path.join(mod.modRequest.platformProjectRoot, name);
            fs.mkdirSync(to, { recursive: true });
            for (const source of sources) {
                fs.copyFileSync(
                    path.join(root, from, source),
                    path.join(to, path.basename(source))
                );
            }
            for (const [file, source] of Object.entries(resources)) {
                fs.copyFileSync(path.join(root, source), path.join(to, file));
            }
            fs.writeFileSync(path.join(to, "Info.plist"), infoPlist(mod, info(mod)));
            fs.writeFileSync(path.join(to, `${name}.entitlements`), entitlements(mod));
            return mod;
        },
    ]);

function addTarget(project, bundleId, { name, sources, resources }) {
    // The library keeps the name in quotes.
    if (project.pbxTargetByName(`"${name}"`)) return;
    // A new project has no such sections, and `addTarget` then leaves the dependency out.
    const objects = project.hash.project.objects;
    objects.PBXTargetDependency ??= {};
    objects.PBXContainerItemProxy ??= {};

    const target = project.addTarget(name, "app_extension", name, bundleId);
    const files = sources.map((source) => path.basename(source));
    const others = Object.keys(resources);
    project.addBuildPhase(files, "PBXSourcesBuildPhase", "Sources", target.uuid);
    project.addBuildPhase([], "PBXFrameworksBuildPhase", "Frameworks", target.uuid);
    project.addBuildPhase(others, "PBXResourcesBuildPhase", "Resources", target.uuid);
    // Not the Info.plist: `INFOPLIST_FILE` below names it. The library gives files of one name one
    // entry, so the second extension's would be the first's, and Xcode refuses such a project.
    const group = project.addPbxGroup([...files, ...others, `${name}.entitlements`], name, name);
    project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);

    const settings = {
        CODE_SIGN_ENTITLEMENTS: `${name}/${name}.entitlements`,
        CODE_SIGN_STYLE: "Automatic",
        GENERATE_INFOPLIST_FILE: "NO",
        INFOPLIST_FILE: `${name}/Info.plist`,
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

/**
 * `ending`: what its bundle identifier has after the app's. `from`: the folder of `sources`, which
 * are compiled into the extension. `resources`: its other files, by the name they get in it.
 * `info`: `{displayName, entries}` of its Info.plist.
 */
const withExtension = (config, { ending, ...extension }) =>
    withXcodeProject(withFiles(config, extension), (mod) => {
        addTarget(mod.modResults, `${mod.ios.bundleIdentifier}.${ending}`, extension);
        return mod;
    });

module.exports = { APP_GROUPS, groupOf, withExtension };
