import { useWindowDimensions } from "react-native";

/** The system's accessibility text sizes, where things stand below each other, not side by side. */
export const useLargeText = (): boolean => useWindowDimensions().fontScale >= 1.5;
