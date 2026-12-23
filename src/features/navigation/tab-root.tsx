import { Stack, useRouter } from "expo-router";

import { MessageView } from "@/components/message-view";
import { useMessages } from "@/i18n";

/** PLACEHOLDER content of a tab's first screen, with the quick capture button. */
export function TabRoot({ onLayout }: { onLayout?: () => void }) {
    const t = useMessages();
    const router = useRouter();
    return (
        <>
            <Stack.Toolbar placement="left">
                <Stack.Toolbar.Button
                    icon="person.crop.circle"
                    accessibilityLabel={t.account.open}
                    onPress={() => router.push("/account")}
                />
            </Stack.Toolbar>
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button
                    icon="square.and.pencil"
                    accessibilityLabel={t.capture.open}
                    onPress={() => router.push("/capture")}
                />
            </Stack.Toolbar>
            <MessageView
                onLayout={onLayout}
                title={t.placeholder.title}
                body={t.placeholder.body}
            />
        </>
    );
}
