const path = require("node:path");

const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// What the screens use of four libraries does not work on Android, so there they get ours: Apple's
// symbol names are translated, the top bar is drawn by the app, room is made for the keyboard, and
// the date picker is a button that opens the system's dialog.
const ours = (file) => path.join(__dirname, "src/platform", file);
const STAND_INS = {
    "@react-native-community/datetimepicker": ours("date-picker-android.tsx"),
    "expo-symbols": ours("symbols-android.tsx"),
    "expo-router": ours("expo-router-android.tsx"),
    "react-native-keyboard-controller": ours("keyboard-android.tsx"),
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
