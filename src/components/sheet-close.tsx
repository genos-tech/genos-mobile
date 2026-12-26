import { Stack, useRouter } from "expo-router";

import { useMessages } from "@/i18n";

/**
 * How high the bar of a sheet is, with a little room under the last line: for a sheet that is only
 * as high as what it holds.
 */
export const SHEET_BAR = 84;

/** The system's own x of a sheet. Swiping the sheet down does the same. */
export function SheetClose() {
    const label = useMessages().chat.close;
    const router = useRouter();
    return (
        <Stack.Toolbar placement="left">
            <Stack.Toolbar.Button
                icon="xmark"
                accessibilityLabel={label}
                onPress={() => router.back()}
            />
        </Stack.Toolbar>
    );
}
