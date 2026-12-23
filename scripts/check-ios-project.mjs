// Checks the Xcode project that `expo prebuild` generated for a RELEASE (APP_VARIANT=production).
import { readdirSync, readFileSync, existsSync } from "node:fs";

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
if (problems.length) {
    console.error(`Release project check failed:\n- ${problems.join("\n- ")}`);
    process.exit(1);
}
console.log("Release project check passed.");
