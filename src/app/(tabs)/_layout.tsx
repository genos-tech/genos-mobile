import { NativeTabs } from "expo-router/native-tabs";

import { GenosLine } from "@/features/navigation/genos-line";
import { TABS } from "@/features/navigation/tabs";
import { useMessages } from "@/i18n";
import { omitted } from "@/platform/simulator-check";
import { hasTabBarAccessory } from "@/platform/system";
import { colors } from "@/theme";

/** The system's own tab bar, with the Genos line above it. */
export default function TabsLayout() {
    const t = useMessages();
    return (
        <NativeTabs
            tintColor={colors.selectedTab}
            badgeBackgroundColor={colors.accent}
            minimizeBehavior="onScrollDown"
        >
            {hasTabBarAccessory && !omitted("line") ? (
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
                </NativeTabs.Trigger>
            ))}
        </NativeTabs>
    );
}
