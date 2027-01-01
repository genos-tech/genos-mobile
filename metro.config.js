const path = require("node:path");

const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// What the screens use of four libraries does not work on Android, so there they get ours: Apple's
// symbol names are translated, the top bar is drawn by the app, room is made for the keyboard, and
// the date picker is a button that opens the system's dialog.
// In a folder of their own: Metro remembers what a name means per folder, not per file, and in
// here a name means the library itself.
const standIns = path.join(__dirname, "src/platform/android-stand-ins") + path.sep;
const ours = (file) => standIns + file;
const STAND_INS = {
    "@react-native-community/datetimepicker": ours("date-picker.tsx"),
    "expo-symbols": ours("symbols.tsx"),
    "expo-router": ours("expo-router.tsx"),
    "react-native-keyboard-controller": ours("keyboard.tsx"),
};
const screens = path.join(__dirname, "src") + path.sep;

config.resolver.resolveRequest = (context, name, platform) => {
    const ownFile = STAND_INS[name];
    const from = context.originModulePath;
    return platform === "android" &&
        ownFile &&
        from.startsWith(screens) &&
        !from.startsWith(standIns)
        ? { type: "sourceFile", filePath: ownFile }
        : context.resolveRequest(context, name, platform);
};

module.exports = config;
