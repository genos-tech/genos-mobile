const path = require("node:path");

const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// What the screens use of two libraries shows nothing on Android, so there they get ours: Apple's
// symbol names are translated, and the top bar is drawn by the app.
const ours = (file) => path.join(__dirname, "src/platform", file);
const STAND_INS = {
    "expo-symbols": ours("symbols-android.tsx"),
    "expo-router": ours("expo-router-android.tsx"),
};
const screens = path.join(__dirname, "src") + path.sep;

config.resolver.resolveRequest = (context, name, platform) => {
    const ownFile = STAND_INS[name];
    const from = context.originModulePath;
    // A stand-in gets the library itself.
    return platform === "android" && ownFile && from !== ownFile && from.startsWith(screens)
        ? { type: "sourceFile", filePath: ownFile }
        : context.resolveRequest(context, name, platform);
};

module.exports = config;
