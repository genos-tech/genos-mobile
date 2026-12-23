import { Stack, useRouter } from "expo-router";

import { MessageView } from "@/components/message-view";
import { useMessages } from "@/i18n";
import { hasTabBarAccessory } from "@/platform/system";

/** PLACEHOLDER content of a tab's first screen, with the account button. */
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
            {/* Where the system has no line above the tab bar, its two buttons are here. */}
            {hasTabBarAccessory ? null : (
                <Stack.Toolbar placement="right">
                    <Stack.Toolbar.Button
                        icon="pencil.line"
                        accessibilityLabel={t.capture.open}
                        onPress={() => router.push("/capture")}
                    />
                    <Stack.Toolbar.Button
                        icon="sparkles"
                        accessibilityLabel={t.ask.open}
                        onPress={() => router.push("/ask")}
                    />
                </Stack.Toolbar>
            )}
            <MessageView
                onLayout={onLayout}
                title={t.placeholder.title}
                body={t.placeholder.body}
            />
        </>
    );
}
