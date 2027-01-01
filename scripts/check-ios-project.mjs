// Checks the Xcode project that `expo prebuild` generated for a RELEASE (APP_VARIANT=production).
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, existsSync } from "node:fs";

import { huddleProblems } from "./check-ios-huddle.mjs";

const app = readdirSync("ios").find((name) => existsSync(`ios/${name}/Info.plist`));
if (!app) throw new Error("No ios/<app>/Info.plist. Run `npm run prebuild:ios` first.");
const plist = readFileSync(`ios/${app}/Info.plist`, "utf8");
const project = readFileSync(`ios/${app}.xcodeproj/project.pbxproj`, "utf8");

const value = (key) => plist.match(new RegExp(`<key>${key}</key>\\s*<(true|false)/>`))?.[1];
const problems = [];
if (value("NSAllowsArbitraryLoads") !== "false") problems.push("plain HTTP must be off");
if (value("NSAllowsLocalNetworking") !== "false") problems.push("local networking must be off");
if (!/PRODUCT_BUNDLE_IDENTIFIER = "?dev\.genosai\.app"?;/.test(project)) {
    problems.push("the release bundle identifier must be dev.genosai.app");
}
const linked = JSON.parse(
    execFileSync("npx", ["expo-modules-autolinking", "resolve", "-p", "apple", "--json"], {
        encoding: "utf8",
    })
).modules;
// Without it the app builds, and no picture ever loads.
if (!linked.some(({ pods }) => pods.some(({ podName }) => podName === "GenosTransfer"))) {
    problems.push("the file transfer must be linked");
}
// Without it the app builds, and a part of a screen that opens a menu is not there.
if (!linked.some(({ pods }) => pods.some(({ podName }) => podName === "GenosMenu"))) {
    problems.push("the menu must be linked");
}
// Without it the app builds, and a board shows its outline each time it is opened.
if (!linked.some(({ pods }) => pods.some(({ podName }) => podName === "GenosPicture"))) {
    problems.push("the picture of a page must be linked");
}
// Without it everything works, and the system keeps answers of the server in a file of its own.
if (!linked.some((one) => one.appDelegateSubscribers.includes("WebCacheOff"))) {
    problems.push("the web cache must be turned off at the start");
}
// Without it everything works, and the app switcher shows the last chat or note.
if (!linked.some((one) => one.appDelegateSubscribers.includes("ScreenCover"))) {
    problems.push("the screen must be covered in the app switcher");
}
// Without one of these the app builds and runs, and no notification arrives or can be read.
const entitlements = readFileSync(`ios/${app}/${app}.entitlements`, "utf8");
if (!entitlements.includes("<key>aps-environment</key>")) {
    problems.push("a release must be able to get notifications");
}
// Without it a link of the website opens in the browser, with the app on the phone.
if (!entitlements.includes("<string>applinks:genosai.dev</string>")) {
    problems.push("links of genosai.dev must open the release");
}
if (!entitlements.includes("<string>group.dev.genosai.app</string>")) {
    problems.push("the app must share its group with the notification extension");
}
if (!/PRODUCT_BUNDLE_IDENTIFIER = "?dev\.genosai\.app\.notifications"?;/.test(project)) {
    problems.push("the notification extension must be in the project");
}
// Without one of these a notification of a message has no picture of who wrote it.
if (!entitlements.includes("<key>com.apple.developer.usernotifications.communication</key>")) {
    problems.push("a release must be able to show who a message is from");
}
if (!plist.includes("<string>INSendMessageIntent</string>")) {
    problems.push("the app must name the message intent");
}
const marks = ["claude", "chatgpt", "cursor", "windsurf"].map((app) => `mark-${app}.png`);
for (const mark of marks) {
    if (!project.includes(`${mark} in Resources`)) {
        problems.push(`the notification extension must hold ${mark}`);
    }
}
// Without one of these that sound can be chosen, and the phone plays its own in its place.
const { sounds } = JSON.parse(readFileSync("modules/genos-push/sounds.json", "utf8"));
for (const { id } of sounds) {
    if (!project.includes(`${id}.wav in Resources`)) {
        problems.push(`the app must hold the sound ${id}.wav`);
    }
}
if (!linked.some(({ pods }) => pods.some(({ podName }) => podName === "GenosPush"))) {
    problems.push("the key of the notifications must be linked");
}
// Without it a notification has a Reply, and what is typed there goes nowhere.
if (!linked.some((one) => one.appDelegateSubscribers.includes("PushReplyHost"))) {
    problems.push("an answer to a notification must be listened for from the start");
}
// Without one of these a call comes as a notification only, or cannot be answered on a locked phone.
if (!linked.some((one) => one.appDelegateSubscribers.includes("RingHost"))) {
    problems.push("a call must be listened for from the start");
}
if (!/<key>UIBackgroundModes<\/key>\s*<array>[^/]*(<\/string>[^/]*)*<string>voip</.test(plist)) {
    problems.push("iOS must be able to start the release for a call");
}
if (!readFileSync(`ios/${app}/AppDelegate.swift`, "utf8").includes("genosStartWithoutScreen")) {
    problems.push("the app must be able to start without a screen");
}
// Without one of these nobody can share their screen in a call, or the call shows nothing of it.
if (!/PRODUCT_BUNDLE_IDENTIFIER = "?dev\.genosai\.app\.screen"?;/.test(project)) {
    problems.push("the screen extension must be in the project");
}
if (!plist.includes("<string>dev.genosai.app.screen</string>")) {
    problems.push("the app must name its screen extension");
}
if (!linked.some(({ pods }) => pods.some(({ podName }) => podName === "GenosScreen"))) {
    problems.push("the way to share the screen must be linked");
}
for (const file of [`ios/${app}/Info.plist`, "ios/GenosScreenShare/Info.plist"]) {
    const group = /<key>RTCAppGroupIdentifier<\/key>\s*<string>group\.dev\.genosai\.app<\/string>/;
    if (!group.test(readFileSync(file, "utf8"))) {
        problems.push(`${file} must name the folder of the shared screen`);
    }
}
// Without one of these Genos is not in the share sheet, or what is shared never gets to the app.
if (!/PRODUCT_BUNDLE_IDENTIFIER = "?dev\.genosai\.app\.share"?;/.test(project)) {
    problems.push("the share extension must be in the project");
}
if (!linked.some(({ pods }) => pods.some(({ podName }) => podName === "GenosSharedIn"))) {
    problems.push("what is shared must be linked");
}
// The app would import the extension in place of its own part, and not compile.
for (const extension of ["GenosNotifications", "GenosShare", "GenosScreenShare"]) {
    if (linked.some(({ pods }) => pods.some(({ podName }) => podName === extension))) {
        problems.push(`no part of the app may be called ${extension} as well`);
    }
}
const shareInfo = readFileSync("ios/GenosShare/Info.plist", "utf8");
for (const [name, text] of [
    ["ios/GenosShare/Info.plist", shareInfo],
    [`ios/${app}/Info.plist`, plist],
]) {
    if (!/<key>GenosShareGroup<\/key>\s*<string>group\.dev\.genosai\.app<\/string>/.test(text)) {
        problems.push(`${name} must name the folder of what is shared`);
    }
}
if (!shareInfo.includes("<string>genos://share</string>")) {
    problems.push("the share extension must open the release");
}
// Xcode refuses a project that lists one file in two groups, and not every Xcode version says so.
const grouped = [...project.matchAll(/isa = PBXGroup;\s*children = \(([^)]*)\)/g)].flatMap(
    (group) => group[1].match(/\b[0-9A-F]{24}\b/g) ?? []
);
if (new Set(grouped).size !== grouped.length) {
    problems.push("no file may be in two groups of the project");
}
problems.push(...huddleProblems());
if (problems.length) {
    console.error(`Release project check failed:\n- ${problems.join("\n- ")}`);
    process.exit(1);
}
console.log("Release project check passed.");
