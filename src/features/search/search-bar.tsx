import { Stack } from "expo-router";
import { type ComponentProps, useRef } from "react";
import { Settings } from "react-native";

import { useTestPress } from "@/platform/test-press";

type Bar = ComponentProps<typeof Stack.SearchBar>;
type Commands = NonNullable<NonNullable<Bar["ref"]>["current"]>;

/** A magnifier in the bar at the top, which opens the system's own search field. */
export function SearchBar({
    placeholder,
    test,
    onType,
    onOpen,
}: {
    placeholder: string;
    /** What the simulator job calls it. */
    test: string;
    onType: (text: string) => void;
    /** The field has the keyboard, or lost it. */
    onOpen?: (open: boolean) => void;
}) {
    const field = useRef<Commands>(null);
    useTestPress(test, () => {
        const words = String(Settings.get("genosTestQuery") ?? "");
        field.current?.focus();
        field.current?.setText(words);
        onType(words);
    });
    return (
        <Stack.SearchBar
            ref={field}
            placeholder={placeholder}
            placement="integratedButton"
            // At the top, where the bar is, and not in a bar at the bottom.
            allowToolbarIntegration={false}
            // Before iOS 26 it is a field below the bar. Messages are upside down, so it would
            // come and go at the wrong end.
            hideWhenScrolling={false}
            autoCapitalize="none"
            onChangeText={(event) => onType(event.nativeEvent.text)}
            onFocus={() => onOpen?.(true)}
            onBlur={() => onOpen?.(false)}
            onCancelButtonPress={() => {
                onType("");
                onOpen?.(false);
            }}
        />
    );
}
