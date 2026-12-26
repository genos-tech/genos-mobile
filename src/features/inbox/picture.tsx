import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { Image, View } from "react-native";

import { ViaAppMark } from "@/components/via-app-mark";
import { Face } from "@/features/people/face";
import { colors, radius } from "@/theme";
import type { ActivityRow } from "@shared/inbox-row";

import genosMark from "../../../assets/genos-mark.png";

const SIZE = 40;

/** Stands where a person's picture stands, when no person did it. */
export function Tile({ icon, size }: { icon: SymbolViewProps["name"]; size: number }) {
    return (
        <View
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
                width: SIZE,
                height: SIZE,
                borderRadius: radius.full,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: colors.accentSubtle,
            }}
        >
            <SymbolView name={icon} tintColor={colors.accentText} size={size} />
        </View>
    );
}

export function Picture({ of }: { of: ActivityRow["picture"] }) {
    if (typeof of === "object" && "ai" in of) {
        return <ViaAppMark app={of.ai} size={SIZE} fixed spoken />;
    }
    if (of === "bell") return <Tile icon="bell.fill" size={21} />;
    if (of === "app") return <Tile icon="puzzlepiece.extension.fill" size={20} />;
    if (of === "genos") {
        // The mark has its own colors and is never tinted.
        return <Image source={genosMark} accessible={false} style={{ width: SIZE, height: 38 }} />;
    }
    return <Face name={of.person} size={SIZE} userId={of.userId} />;
}
