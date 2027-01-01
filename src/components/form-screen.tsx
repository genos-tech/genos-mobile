import { createContext, type ReactNode, useCallback, useContext, useRef } from "react";
import {
    type HostInstance,
    Keyboard,
    Platform,
    StatusBar,
    useWindowDimensions,
    View,
} from "react-native";
import {
    KeyboardAwareScrollView,
    type KeyboardAwareScrollViewRef,
} from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useSize } from "@/platform/size";
import { colors, spacing } from "@/theme";

/** Scrolls the form to a place in it. */
const ScrollForm = createContext<(y: number) => void>(() => {});

/**
 * What has to be seen when it appears, such as why something failed: where the form is scrolled
 * away from it, or the keyboard is over it, the form scrolls there. In sight, nothing moves.
 * Only straight under `FormScreen`, on a screen without a bar over it: its place is read as a
 * place in the form, and the form as beginning at the top of the window.
 */
export function InSight({ children }: { children: ReactNode }) {
    const scrollTo = useContext(ScrollForm);
    const insets = useSafeAreaInsets();
    const window = useWindowDimensions();
    const part = useRef<HostInstance>(null);
    const looked = useRef(false);

    /** `at` is its place in the form; where it is on the screen is measured. */
    const look = (at: number) =>
        part.current?.measureInWindow((_x, y, _width, height) => {
            const under = Math.max(insets.bottom, Keyboard.metrics()?.height ?? 0);
            if (y >= insets.top && y + height <= window.height - under) return;
            const atTop = at - insets.top - spacing.md;
            // From below it comes up only as far as needed, so that what is over it stays. One
            // taller than the room is read from its beginning.
            const end = at + height + spacing.md - (window.height - under);
            scrollTo(y < insets.top ? atTop : Math.min(atTop, end));
        });

    return (
        <View
            ref={part}
            testID="in-sight"
            onLayout={({ nativeEvent }) => {
                // Once: a later change of its place is not a reason to take the person there.
                if (looked.current) return;
                looked.current = true;
                look(nativeEvent.layout.y);
            }}
        >
            {children}
        </View>
    );
}

/** A screen to fill in. It scrolls, and moves up so the keyboard does not cover the fields. */
export function FormScreen({
    children,
    onLayout,
    bare,
}: {
    children: ReactNode;
    onLayout?: () => void;
    /** No bar over it, so it keeps clear of the clock itself: iOS does that, Android does not. */
    bare?: boolean;
}) {
    const scroll = useRef<KeyboardAwareScrollViewRef>(null);
    const size = useSize(onLayout, scroll);
    const scrollTo = useCallback(
        (y: number) => scroll.current?.scrollTo({ y, animated: true }),
        []
    );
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
                paddingTop:
                    spacing.lg +
                    (bare && Platform.OS === "android" ? (StatusBar.currentHeight ?? 0) : 0),
                gap: spacing.md,
            }}
        >
            <ScrollForm.Provider value={scrollTo}>{children}</ScrollForm.Provider>
        </KeyboardAwareScrollView>
    );
}
