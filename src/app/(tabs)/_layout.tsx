import { useSegments } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { useState } from "react";
import { Platform } from "react-native";

import { useUnreadChats } from "@/features/chats/use-chats";
import { useInboxCount } from "@/features/inbox/use-inbox";
import { GenosLine } from "@/features/navigation/genos-line";
import { useListMoving } from "@/features/navigation/list-moving";
import { TABS } from "@/features/navigation/tabs";
import { useMessages } from "@/i18n";
import { hasTabBarAccessory } from "@/platform/system";
import { colors, useLargeText } from "@/theme";

const WITHOUT_BAR: ReadonlySet<string> = new Set([
    "chat",
    "task",
    "note",
    "dashboard",
    "board",
    "manage",
]);

/** The system's own tab bar, with the Genos line above it. */
export default function TabsLayout() {
    const t = useMessages();
    const news: Partial<Record<string, number>> = {
        chats: useUnreadChats(),
        inbox: useInboxCount(),
    };
    // The bottom of a chat or a task belongs to the field to write in, that of a page of the web
    // app to the page.
    const segments: string[] = useSegments();
    const asks = segments.some((segment) => WITHOUT_BAR.has(segment));
    const [writing, setWriting] = useState(asks);
    // A sheet over a chat is not a page of a tab: under it the bar stays as it was.
    if (segments[0] === "(tabs)" && asks !== writing) setWriting(asks);
    const chats = segments.includes("(chats)");
    const [inChats, setInChats] = useState(chats);
    if (segments[0] === "(tabs)" && chats !== inChats) setInChats(chats);
    // At large text the line covers most of what is left to read, so it steps aside for a scroll.
    const large = useLargeText();
    const scrolled = useListMoving() && large;
    return (
        <NativeTabs
            tintColor={colors.selectedTab}
            badgeBackgroundColor={colors.accent}
            hidden={writing}
            minimizeBehavior="never"
            // Android's own pill behind the chosen tab is dark enough to hide the icon on it.
            {...(Platform.OS === "android" && {
                indicatorColor: colors.accentSubtle,
                iconColor: { default: colors.textSecondary, selected: colors.selectedTab },
                labelVisibilityMode: "labeled" as const,
            })}
        >
            {hasTabBarAccessory && !writing && !scrolled ? (
                <NativeTabs.BottomAccessory>
                    <GenosLine small={inChats} />
                </NativeTabs.BottomAccessory>
            ) : null}
            {TABS.map((tab) => (
                <NativeTabs.Trigger
                    key={tab.group}
                    name={tab.group}
                    // Each list says itself whether it leaves room for the bars. The messages of a
                    // chat are upside down: the system would leave the room at the wrong end.
                    disableAutomaticContentInsets
                >
                    <NativeTabs.Trigger.Icon
                        sf={{ default: tab.sf, selected: tab.sfSelected }}
                        md={tab.md}
                    />
                    <NativeTabs.Trigger.Label>{t.tabs[tab.name]}</NativeTabs.Trigger.Label>
                    {news[tab.name] ? (
                        <NativeTabs.Trigger.Badge>
                            {String(news[tab.name])}
                        </NativeTabs.Trigger.Badge>
                    ) : null}
                </NativeTabs.Trigger>
            ))}
        </NativeTabs>
    );
}
