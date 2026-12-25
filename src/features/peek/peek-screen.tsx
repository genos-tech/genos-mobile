/** What a held row shows, as a sheet with a button that opens it. */
import { Stack, useRouter } from "expo-router";
import { useEffect, useState } from "react";

import { useMessages } from "@/i18n";

import { currentPeek } from "./peek";
import { PeekContent } from "./peek-content";

export function PeekScreen() {
    const t = useMessages();
    const router = useRouter();
    const [request] = useState(currentPeek);
    useEffect(() => {
        if (!request) router.back();
    }, [request, router]);
    if (!request) return null;
    return (
        <>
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
            <PeekContent peek={request.peek} />
        </>
    );
}
