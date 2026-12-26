import { I18nManager } from "react-native";

// Right to left, React Native mirrors a whole scroll view and mirrors its content back. The system
// draws a large title inside that scroll view and does not mirror it back, so the title came out
// backwards (react-native-screens issue 4280). A list under a large title is therefore not
// mirrored itself; only what is in it is laid out right to left.

/** For the `style` of a list under a large title. */
export const unmirrored = I18nManager.isRTL ? ({ direction: "ltr" } as const) : null;
/** For its `contentContainerStyle`. */
export const rightToLeftContent = I18nManager.isRTL ? ({ direction: "rtl" } as const) : null;
