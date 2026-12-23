/** What this version of the system can do. */
import { Platform } from "react-native";

/** The line above the tab bar is a system part that starts with iOS 26. */
export const hasTabBarAccessory =
    Platform.OS === "ios" && Number.parseInt(String(Platform.Version), 10) >= 26;
