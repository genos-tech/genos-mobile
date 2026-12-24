import type { ReactNode } from "react";
import { ScrollView } from "react-native";

import { useSize } from "@/platform/size";
import { colors, spacing } from "@/theme";

/** A screen to fill in. It scrolls, and moves up so the keyboard does not cover the fields. */
export function FormScreen({
    children,
    onLayout,
}: {
    children: ReactNode;
    onLayout?: () => void;
}) {
    const size = useSize(onLayout);
    return (
        <ScrollView
            {...size}
            contentInsetAdjustmentBehavior="automatic"
            automaticallyAdjustKeyboardInsets
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            style={{ backgroundColor: colors.background }}
            contentContainerStyle={{
                padding: spacing.md,
                paddingTop: spacing.lg,
                gap: spacing.md,
            }}
        >
            {children}
        </ScrollView>
    );
}
