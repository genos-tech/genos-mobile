import { Stack, useRouter } from "expo-router";
import type { ReactElement } from "react";

import { MessageView } from "@/components/message-view";
import { useCapture } from "@/features/capture/use-capture";
import { useMessages } from "@/i18n";
import { hasTabBarAccessory } from "@/platform/system";
import { format } from "@shared/format";

/** What the header of every tab's first screen has. The chats also have "New chat". */
export function TabToolbar({
    compose,
    menu,
}: {
    compose?: boolean;
    /** One more button. A `Stack.Toolbar.Menu` itself: the bar does not look inside a component. */
    menu?: ReactElement | null;
}) {
    const t = useMessages();
    const router = useRouter();
    const toCheck = useCapture()?.items.filter((item) => item.stopped).length ?? 0;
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
            {hasTabBarAccessory && !compose && !menu ? null : (
                <Stack.Toolbar placement="right">
                    {hasTabBarAccessory ? null : (
                        <Stack.Toolbar.Button
                            icon={toCheck ? "exclamationmark.circle" : "pencil.line"}
                            accessibilityLabel={
                                toCheck
                                    ? `${t.capture.open}, ${format(t.capture.check, { count: toCheck })}`
                                    : t.capture.open
                            }
                            onPress={() => router.push("/capture")}
                        />
                    )}
                    {hasTabBarAccessory ? null : (
                        <Stack.Toolbar.Button
                            icon="sparkles"
                            accessibilityLabel={t.ask.open}
                            onPress={() => router.push("/ask")}
                        />
                    )}
                    {compose ? (
                        <Stack.Toolbar.Button
                            icon="square.and.pencil"
                            accessibilityLabel={t.newChat.title}
                            onPress={() => router.push("/new-chat")}
                        />
                    ) : null}
                    {menu}
                </Stack.Toolbar>
            )}
        </>
    );
}

/** PLACEHOLDER content of a tab's first screen. */
export function TabRoot() {
    const t = useMessages();
    return (
        <>
            <TabToolbar />
            <MessageView title={t.placeholder.title} body={t.placeholder.body} />
        </>
    );
}
