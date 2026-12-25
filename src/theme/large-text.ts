import { useWindowDimensions } from "react-native";

/** The system's accessibility text sizes, where things stand below each other, not side by side. */
export const useLargeText = (): boolean => useWindowDimensions().fontScale >= 1.5;

/** How much larger a symbol in a line of text is drawn, so that it does not get lost in it. */
export const useIconScale = (): number => (useLargeText() ? 1.7 : 1);
