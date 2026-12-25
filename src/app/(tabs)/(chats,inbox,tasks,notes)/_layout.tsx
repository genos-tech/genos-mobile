import { Stack } from "expo-router";

import { useMessages } from "@/i18n";
import { solidBar } from "@/theme/navigation";

/**
 * One native stack per tab. The chat, task and note screens belong to all of them, so a task
 * opened from the inbox stays in the inbox, and "back" returns to where the person was.
 */
export const unstable_settings = {
    chats: { anchor: "index" },
    inbox: { anchor: "inbox" },
    tasks: { anchor: "tasks" },
    notes: { anchor: "notes" },
};

export default function TabStack({ segment }: { segment: string }) {
    const t = useMessages();
    const tab = segment.replace(/[()]/g, "") as keyof typeof t.tabs;
    const root = tab === "chats" ? "index" : tab;
    return (
        <Stack screenOptions={{ headerBackButtonDisplayMode: "minimal" }}>
            <Stack.Screen
                name={root}
                options={{ title: t.tabs[tab], headerLargeTitleEnabled: true }}
            />
            <Stack.Screen name="chat/[id]" options={solidBar} />
            <Stack.Screen name="chat/[id]/thread/[root]" options={solidBar} />
            <Stack.Screen name="note/[id]" options={solidBar} />
            <Stack.Screen name="task/[id]/description" options={solidBar} />
            <Stack.Screen name="dashboard" options={solidBar} />
            <Stack.Screen name="project/[id]/board" options={solidBar} />
            <Stack.Screen name="project/[id]/manage" options={solidBar} />
            <Stack.Screen name="project/[id]/profile" />
        </Stack>
    );
}
