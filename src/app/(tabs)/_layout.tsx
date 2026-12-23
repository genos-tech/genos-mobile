import { NativeTabs } from "expo-router/native-tabs";

import { useUnreadChats } from "@/features/chats/use-chats";
import { GenosLine } from "@/features/navigation/genos-line";
import { TABS } from "@/features/navigation/tabs";
import { useMessages } from "@/i18n";
import { hasTabBarAccessory } from "@/platform/system";
import { colors } from "@/theme";

/** The system's own tab bar, with the Genos line above it. */
export default function TabsLayout() {
    const t = useMessages();
    const unread = useUnreadChats();
    return (
        <NativeTabs
            tintColor={colors.selectedTab}
            badgeBackgroundColor={colors.accent}
            minimizeBehavior="onScrollDown"
        >
            {hasTabBarAccessory ? (
                <NativeTabs.BottomAccessory>
                    <GenosLine />
                </NativeTabs.BottomAccessory>
            ) : null}
            {TABS.map((tab) => (
                <NativeTabs.Trigger key={tab.group} name={tab.group}>
                    <NativeTabs.Trigger.Icon
                        sf={{ default: tab.sf, selected: tab.sfSelected }}
                        md={tab.md}
                    />
                    <NativeTabs.Trigger.Label>{t.tabs[tab.name]}</NativeTabs.Trigger.Label>
                    {tab.name === "chats" && unread ? (
                        <NativeTabs.Trigger.Badge>{String(unread)}</NativeTabs.Trigger.Badge>
                    ) : null}
                </NativeTabs.Trigger>
            ))}
        </NativeTabs>
    );
}
