/** One bar of an outline, with the Genos light running across it. */
import { type ColorValue, View } from "react-native";

import { colors, radius as radii } from "@/theme";
import type { Width } from "@shared/loading-shape";

import { Light } from "./light";

export function Bone({
    width,
    height,
    radius = radii.full,
    color = colors.fill,
}: {
    width: Width;
    height: number;
    radius?: number;
    color?: ColorValue;
}) {
    return (
        <View
            style={{
                width,
                height,
                flexShrink: 1,
                borderRadius: radius,
                borderCurve: "continuous",
                backgroundColor: color,
                overflow: "hidden",
            }}
        >
            <Light />
        </View>
    );
}
