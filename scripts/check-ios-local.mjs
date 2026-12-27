// Checks the Xcode project of a LOCAL build made without `APP_PUSH`: a free Apple developer team
// signs it, and cannot sign push.
import { existsSync, readdirSync, readFileSync } from "node:fs";

import { huddleProblems } from "./check-ios-huddle.mjs";

const app = readdirSync("ios").find((name) => existsSync(`ios/${name}/Info.plist`));
if (!app) throw new Error("No ios/<app>/Info.plist. Run `npm run prebuild:ios` first.");
const entitlements = readFileSync(`ios/${app}/${app}.entitlements`, "utf8");
const project = readFileSync(`ios/${app}.xcodeproj/project.pbxproj`, "utf8");
const paid = /aps-environment|application-groups|associated-domains|usernotifications/.test(
    entitlements
);
const plist = readFileSync(`ios/${app}/Info.plist`, "utf8");
// The app offers what these name.
const offered = /<string>voip<|RTCScreenSharingExtension/.test(plist);
if (paid || offered || /\.notifications|GenosShare|GenosScreenShare/.test(project)) {
    console.error("A local build without APP_PUSH must not ask for what needs a paid team.");
    process.exit(1);
}
const missing = huddleProblems();
if (missing.length) {
    console.error(`Local project check failed:\n- ${missing.join("\n- ")}`);
    process.exit(1);
}
console.log("Local project check passed.");
