// What a huddle needs in the Xcode project, in every build. iOS ends an app that opens the
// microphone or the camera without these texts, and stops a call that is not in front without the
// background mode. Used by both project checks.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";

export function huddleProblems() {
    const app = readdirSync("ios").find((name) => existsSync(`ios/${name}/Info.plist`));
    const plist = readFileSync(`ios/${app}/Info.plist`, "utf8");
    const problems = [];
    const texts = ["NSMicrophoneUsageDescription", "NSCameraUsageDescription"];
    for (const key of texts) {
        const text = plist.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`))?.[1];
        if (!text?.includes("huddle")) problems.push(`${key} must say what a huddle needs it for`);
    }
    const japanese = `ios/${app}/Supporting/ja.lproj/InfoPlist.strings`;
    const strings = existsSync(japanese) ? readFileSync(japanese, "utf8") : "";
    for (const key of texts) {
        if (!strings.includes(`"${key}"`)) problems.push(`${key} must be there in Japanese`);
    }
    const modes = plist.match(/<key>UIBackgroundModes<\/key>\s*<array>([\s\S]*?)<\/array>/)?.[1];
    if (!modes?.includes("<string>audio</string>")) {
        problems.push("a huddle must go on in the background");
    }
    if (!readFileSync("ios/Podfile", "utf8").includes("livekit/podspecs")) {
        problems.push("the Podfile must name where LiveKit publishes WebRTC");
    }
    const linked = Object.keys(
        JSON.parse(
            execFileSync(
                "npx",
                ["expo-modules-autolinking", "react-native-config", "-p", "ios", "--json"],
                { encoding: "utf8" }
            )
        ).dependencies
    );
    for (const name of ["@livekit/react-native", "@livekit/react-native-webrtc"]) {
        if (!linked.includes(name)) problems.push(`${name} must be linked`);
    }
    return problems;
}
