import { Stack } from "expo-router";
import { type ComponentProps, useEffect, useRef } from "react";

import { capSearchText } from "@/platform/search-field";

import { useTestSearch } from "./test-search";

type Bar = ComponentProps<typeof Stack.SearchBar>;
type Commands = NonNullable<NonNullable<Bar["ref"]>["current"]>;

/**
 * The system's own search field: behind a magnifier in the bar at the top, or, with `whenShown`,
 * there below the bar with the keyboard, on a screen that is for searching.
 */
export function SearchBar({
    placeholder,
    test,
    onType,
    onOpen,
    whenShown,
    leave,
}: {
    placeholder: string;
    /** What the simulator job calls it. */
    test: string;
    onType: (text: string) => void;
    /** The field has the keyboard, or lost it. */
    onOpen?: (open: boolean) => void;
    /** Calls `shown` when the screen has slid in, and returns how to stop. */
    whenShown?: (shown: () => void) => () => void;
    /**
     * For a screen that is nothing but the search: the field stands in the bar's place while it
     * is used, and its "close" leaves the screen.
     */
    leave?: () => void;
}) {
    const field = useRef<Commands>(null);
    // Only the first time: on the way back from a result the person looks at what was found. The
    // system ignores a focus while the screen still slides in.
    const focused = useRef(false);
    useEffect(
        () =>
            whenShown?.(() => {
                if (focused.current) return;
                focused.current = true;
                field.current?.focus();
            }),
        [whenShown]
    );
    /** Once: a second "close" must not take the screen under this one away too. */
    const left = useRef(false);
    const tellTest = useTestSearch(test, field, onType);
    // The field is made by the system after this is drawn, and again when it opens.
    useEffect(() => {
        const soon = setTimeout(capSearchText, 500);
        return () => clearTimeout(soon);
    }, []);
    const tell = (open: boolean) => {
        if (open) capSearchText();
        tellTest(open);
        onOpen?.(open);
    };
    return (
        <Stack.SearchBar
            ref={field}
            placeholder={placeholder}
            placement={whenShown ? "stacked" : "integratedButton"}
            // The way back stays where it is.
            hideNavigationBar={whenShown && !leave ? false : undefined}
            obscureBackground={whenShown ? false : undefined}
            // At the top, where the bar is, and not in a bar at the bottom.
            allowToolbarIntegration={false}
            // Before iOS 26 it is a field below the bar. Messages are upside down, so it would
            // come and go at the wrong end.
            hideWhenScrolling={false}
            autoCapitalize="none"
            onChangeText={(event) => onType(event.nativeEvent.text)}
            onFocus={() => tell(true)}
            onBlur={() => tell(false)}
            onCancelButtonPress={() => {
                onType("");
                tell(false);
                if (left.current) return;
                left.current = true;
                leave?.();
            }}
        />
    );
}
