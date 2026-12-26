import { Image, View } from "react-native";

import genosMark from "../../assets/genos-mark.png";

/** Stands where a person's picture stands when Genos itself wrote it. It is never tinted. */
export function GenosMark({ size }: { size: number }) {
    return (
        <View
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}
        >
            <Image
                testID="genos-mark"
                source={genosMark}
                style={{ width: size, height: Math.round(size * 0.95) }}
            />
        </View>
    );
}
