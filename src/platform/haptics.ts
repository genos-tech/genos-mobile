/** What the phone lets the person feel, always next to something they see. */
import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

const feel = (what: () => Promise<void>) => () => {
    // Android's own controls do this, and there is nothing to feel elsewhere.
    if (Platform.OS === "ios") void what().catch(() => {});
};

export const haptics = {
    /** Another one of several was chosen. */
    selection: feel(() => Haptics.selectionAsync()),
    /** A swipe went far enough: it happens when the finger lets go. */
    caught: feel(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
    success: feel(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
    error: feel(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
