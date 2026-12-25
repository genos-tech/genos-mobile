import { Stack } from "expo-router";

import { FlaggedScreen } from "@/features/flags/flagged-screen";
import { useMessages } from "@/i18n";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("flagged");

export default function Flagged() {
    const t = useMessages();
    return (
        <>
            <Stack.Screen options={{ title: t.flagged.title }} />
            <FlaggedScreen onReady={onReady} />
        </>
    );
}
