import { Stack } from "expo-router";
import { type ComponentProps, useRef, useState } from "react";

import { useTestSearch } from "./test-search";

type Bar = ComponentProps<typeof Stack.SearchBar>;
type Commands = NonNullable<NonNullable<Bar["ref"]>["current"]>;

/** A magnifier in the bar at the top, which opens the system's own search field. */
export function SearchBar({
    placeholder,
    test,
    onType,
    onOpen,
    largeTitle = false,
}: {
    placeholder: string;
    /** What the simulator job calls it. */
    test: string;
    onType: (text: string) => void;
    /** The field has the keyboard, or lost it. */
    onOpen?: (open: boolean) => void;
    /** The screen has a large title. It makes room while the field is open, as the system's own do. */
    largeTitle?: boolean;
}) {
    /** What is typed stays when the keyboard goes. */
    const [open, setOpen] = useState(false);
    const [typed, setTyped] = useState(false);
    const type = (text: string) => {
        setTyped(text !== "");
        onType(text);
    };
    const field = useRef<Commands>(null);
    const tellTest = useTestSearch(test, field, type);
    const tell = (now: boolean) => {
        setOpen(now);
        tellTest(now);
        onOpen?.(now);
    };
    return (
        <>
            {largeTitle ? (
                <Stack.Screen options={{ headerLargeTitleEnabled: !open && !typed }} />
            ) : null}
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
                onChangeText={(event) => type(event.nativeEvent.text)}
                onFocus={() => tell(true)}
                onBlur={() => tell(false)}
                onCancelButtonPress={() => {
                    type("");
                    tell(false);
                }}
            />
        </>
    );
}
