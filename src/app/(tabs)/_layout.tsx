import { NativeTabs } from "expo-router/native-tabs";

import { TABS } from "@/features/navigation/tabs";
import { useMessages } from "@/i18n";

/** The system's own tab bar. */
export default function TabsLayout() {
    const t = useMessages();
    return (
        <NativeTabs>
            {TABS.map((tab) => (
                <NativeTabs.Trigger key={tab.group} name={tab.group}>
                    <NativeTabs.Trigger.Icon sf={tab.sf} md={tab.md} />
                    <NativeTabs.Trigger.Label>{t.tabs[tab.name]}</NativeTabs.Trigger.Label>
                </NativeTabs.Trigger>
            ))}
        </NativeTabs>
    );
}
