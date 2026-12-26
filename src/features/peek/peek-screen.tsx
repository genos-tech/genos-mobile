/** What a held row shows, as a sheet with a button that opens it. */
import { Stack, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useWindowDimensions } from "react-native";
import { initialWindowMetrics } from "react-native-safe-area-context";

import { SHEET_BAR, SheetClose } from "@/components/sheet-close";
import { useMessages } from "@/i18n";

import { currentPeek } from "./peek";
import { PeekContent } from "./peek-content";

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
    const needs = height === null ? 1 : (height + SHEET_BAR) / (window.height - EDGES);
    const low = needs < HALF;
    useEffect(() => {
        if (!request) router.back();
    }, [request, router]);
    if (!request) return null;
    return (
        <>
            <Stack.Screen options={{ sheetAllowedDetents: low ? [needs] : [HALF, 1] }} />
            <SheetClose />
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
            <PeekContent peek={request.peek} low={low} onHeight={setHeight} />
        </>
    );
}
