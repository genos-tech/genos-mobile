import { Stack, useRouter } from "expo-router";

import { useMessages } from "@/i18n";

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
