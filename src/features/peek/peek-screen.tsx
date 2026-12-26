/** What a held row shows, as a sheet with a button that opens it. */
import { Stack, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useWindowDimensions } from "react-native";
import { initialWindowMetrics } from "react-native-safe-area-context";

import { useMessages } from "@/i18n";

import { currentPeek } from "./peek";
import { PeekContent } from "./peek-content";

/** The sheet's own bar with its two buttons, and a little room under the last line. */
const BAR = 84;
/** Of the room a sheet can have. What needs more can be pulled up to all of it. */
const HALF = 0.5;
/** The screen's, as a sheet has none of its own. */
const { top = 0, bottom = 0 } = initialWindowMetrics?.insets ?? {};
const EDGES = top + bottom;

export function PeekScreen() {
    const t = useMessages();
    const router = useRouter();
    const [request] = useState(currentPeek);
    const [height, setHeight] = useState<number | null>(null);
    const window = useWindowDimensions();
    // A chat with one message is a low sheet, not half a screen of nothing.
    const needs = height === null ? 1 : (height + BAR) / (window.height - EDGES);
    useEffect(() => {
        if (!request) router.back();
    }, [request, router]);
    if (!request) return null;
    return (
        <>
            <Stack.Screen options={{ sheetAllowedDetents: needs < HALF ? [needs] : [HALF, 1] }} />
            <Stack.Toolbar placement="left">
                <Stack.Toolbar.Button
                    icon="xmark"
                    accessibilityLabel={t.chat.close}
                    onPress={() => router.back()}
                />
            </Stack.Toolbar>
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button
                    icon="arrow.up.forward.square"
                    accessibilityLabel={t.peek.open}
                    onPress={() => {
                        router.back();
                        request.open();
                    }}
                />
            </Stack.Toolbar>
            <PeekContent peek={request.peek} onHeight={setHeight} />
        </>
    );
}
