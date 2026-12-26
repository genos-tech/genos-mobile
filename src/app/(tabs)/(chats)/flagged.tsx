import { Stack } from "expo-router";

import { FlaggedScreen } from "@/features/flags/flagged-screen";
import { useMessages } from "@/i18n";
import { markScreenOpened } from "@/platform/simulator-check";
import { edgeBack } from "@/theme/navigation";

const onReady = () => markScreenOpened("flagged");

export default function Flagged() {
    const t = useMessages();
    return (
        <>
            <Stack.Screen options={{ ...edgeBack, title: t.flagged.title }} />
            <FlaggedScreen onReady={onReady} />
        </>
    );
}
