import type { ReactNode } from "react";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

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
        // Not `automaticallyAdjustKeyboardInsets`: with each change of the keyboard it scrolls to
        // where the content would begin without the bar over it.
        <KeyboardAwareScrollView
            {...size}
            bottomOffset={spacing.lg}
            contentInsetAdjustmentBehavior="automatic"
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
        </KeyboardAwareScrollView>
    );
}
