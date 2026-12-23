/**
 * PLACEHOLDER palette: only the system's own colors, which follow light, dark and increased
 * contrast by themselves. The Genos look is designed separately and replaces these values here,
 * and nowhere else.
 */
import { Color } from "expo-router";
import { Platform, type ColorValue } from "react-native";

const system = (ios: ColorValue, android: ColorValue, other: string): ColorValue =>
    Platform.select({ ios, android, default: other });

export const colors = {
    background: system(Color.ios.systemBackground, Color.android.dynamic.surface, "#ffffff"),
    surface: system(
        Color.ios.secondarySystemBackground,
        Color.android.dynamic.surfaceVariant,
        "#f2f2f7"
    ),
    text: system(Color.ios.label, Color.android.dynamic.onSurface, "#000000"),
    textSecondary: system(
        Color.ios.secondaryLabel,
        Color.android.dynamic.onSurfaceVariant,
        "#3c3c43"
    ),
    separator: system(Color.ios.separator, Color.android.dynamic.outlineVariant, "#c6c6c8"),
    accent: system(Color.ios.systemBlue, Color.android.dynamic.primary, "#007aff"),
    danger: system(Color.ios.systemRed, Color.android.dynamic.error, "#ff3b30"),
};
