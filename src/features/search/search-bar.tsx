import { Stack } from "expo-router";
import { type ComponentProps, useRef } from "react";
import { Settings } from "react-native";

import { useTestSearch } from "./test-search";

type Bar = ComponentProps<typeof Stack.SearchBar>;
type Commands = NonNullable<NonNullable<Bar["ref"]>["current"]>;

let changed = false;
/** Probe only: the chat changes while a person searches. */
function changeHeader() {
    const how = Settings.get("genosTestHeaderChange");
    if (!how || changed) return;
    changed = true;
    const say = (fields: object) =>
        (globalThis as any).probeChats.onEvent("channel.updated", { id: "test-chat-2", ...fields });
    setTimeout(() => {
        if (how === "title") say({ title: "Kiosk launch 2027", memberCount: 1 });
        if (how === "members") say({ memberCount: 12 });
        if (how === "appear") say({ memberCount: 7 });
        if (how === "vanish") say({ memberCount: 1 });
        if (how === "all") {
            say({ memberCount: 12, title: "Kiosk launch 2027" });
            setTimeout(() => say({ memberCount: 1, title: "Kiosk" }), 700);
            setTimeout(() => say({ memberCount: 9, title: "Kiosk launch 2028" }), 1400);
        }
    }, 2500);
}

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
    const tellTest = useTestSearch(test, field, onType);
    const tell = (open: boolean) => {
        tellTest(open);
        onOpen?.(open);
    };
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
            onChangeText={(event) => {
                if (event.nativeEvent.text.length > 3) changeHeader();
                onType(event.nativeEvent.text);
            }}
            onFocus={() => tell(true)}
            onBlur={() => tell(false)}
            onCancelButtonPress={() => {
                onType("");
                tell(false);
            }}
        />
    );
}
