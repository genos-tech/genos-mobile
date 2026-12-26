import { useWindowDimensions } from "react-native";

/** The system's accessibility text sizes, where things stand below each other, not side by side. */
export const useLargeText = (): boolean => isLarge(useWindowDimensions().fontScale);

const isLarge = (fontScale: number) => fontScale >= 1.5;

/** How much larger a symbol in a line of text is drawn, so that it does not get lost in it. */
export const useIconScale = (): number => iconScaleOf(useWindowDimensions().fontScale);

/** The same, where the text size is at hand and no hook can be. */
export const iconScaleOf = (fontScale: number): number => (isLarge(fontScale) ? 1.7 : 1);
